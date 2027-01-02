import {compile} from "./imageViewer_automationGroups.js";
import {registry,specFor} from "./imageViewer_automationRegistry.js";
import {executeOperation,taskPacket,checkTask} from "./imageViewer_automationOperations.js";
import { evaluateValue, valueKinds } from "./imageViewer_automationValues.js";
// File batches are zipped in editorial order. A scalar (e.g. the look reference)
// broadcasts. Barriers require every upstream shot, including on resume.
import { takesClips, cast, order, ports, uid, invalidate, isLoop, loopCount, maxLoopRows, isBatchStage, batchLines } from "./imageViewer_automationModel.js";

export const providers = {
    spaces:"Spaces Agent", codex:"Codex via MCP", claude:"Claude via MCP",
    mcp:"Other MCP client", "codex-cli":"Codex CLI · automatic",
};
export const roles = {
    director:"Creative Director", continuity:"Continuity Supervisor", technical:"Technical QA",
    production:"Production Assistant", compositing:"Compositing Supervisor",
};
export const modelStages = new Set(["agent","qa","sequence","concept","buildScene","matchmove",...Object.values(registry).filter(n=>n.execution==="agent").map(n=>n.id)]);
export function resolveProvider(n, mappings = {}) {
    const choice = n.provider || "spaces";
    if (choice !== "spaces" && !modelStages.has(n.kind)) throw Error("Only Agent tasks and QA accept providers");
    const provider = Object.hasOwn(roles,choice) ? mappings[choice] : choice;
    if (!Object.hasOwn(providers,provider)) throw Error("Assign "+(roles[choice] || choice)+" in Roles before running");
    if (n.kind === "concept" && provider !== "spaces") throw Error("Generate concept needs the Spaces Agent");
    if ((["buildScene","matchmove"].includes(n.kind) || specFor(n)?.task && n.kind!=="structured") && !["codex","claude","mcp"].includes(provider))
        throw Error(n.name+" requires a connected MCP client");
    if (n.kind==="structured" && provider==="codex-cli") throw Error("Choose Spaces or a connected MCP client for typed tasks");
    return provider;
}

export function externalJobs(g) {
    return Object.values(g.runs).flatMap(rows => Object.values(rows))
        .filter(row => row.state === "running" && row.job?.external);
}

export function clientPrompt(job) {
    return "Using Spaces MCP, list automation_pending_tasks for run "+job.run+" and provider "+job.external+
        ". For each matching task, use automation_get_task, inspect the brief and attached images yourself, "+
        "then call automation_submit_result with its receipt. For buildScene, reconstruct the environment as editable "+
        "geometry with a matching camera and lights using the supplied scene schema. For matchmove, reconstruct one "+
        "environment and align each plate’s first view using the solve data and shared landmarks. For structured tasks return only the named values using the task schema and enabled capabilities. For other tasks return "+
        "the requested reply or findings. Check again for the next stage. "+
        "If evidence is insufficient, report unavailable. Do not call agenty_turn, change files or approve shots.";
}

const localStages = new Set([...valueKinds,"files","variants","image","text","approval","for","each","if","merge"]);
const skip = Symbol("inactive branch");
function matches(op, value, target) {
    switch (op) {
        case "equals": return value === target;
        case "differs": return value !== target;
        case "contains": return value.includes(target);
        case "starts": return value.startsWith(target);
        case "ends": return value.endsWith(target);
        case "empty": return !value.trim();
        case "greater":
        case "less": {
            const a = cast("number",value), b = cast("number",target);
            return op === "greater" ? a > b : a < b;
        }
    }
}

function report(review) {
    return [review.summary, ...(review.windows || []).flatMap(w => w.checks.map(c =>
        [c.result, c.criterion, c.note].filter(Boolean).join(" · ")))].filter(Boolean).join("\n");
}
// Permit one correction only on an explicit prompt socket of a leaf workflow.
// Sibling consumers would otherwise keep results from a superseded generation.
export function repairTargets(doc, qa) {
    const source = doc.wires.find(w => w.to === qa.id && w.in === "file")?.from;
    const workflow = doc.nodes.find(n => n.id === source && n.kind === "workflow");
    if (!workflow || doc.wires.filter(w => w.from === source).length !== 1) return [];
    return ports(workflow).inputs.filter(p => p.type === "text" && /^(text|prompt|positive_prompt)$/.test(p.path.at(-1))
        && !workflow.locked.includes(p.id) && !doc.wires.some(w => w.to === source && w.in === p.id));
}

export function planRun(doc, test = false) {
    doc=compile(doc);
    const sizes = new Map(), aggregate = new Set(), unknown=new Set();
    return order(doc).map(n => {
        const incoming = doc.wires.filter(w => w.to === n.id);
        if (n.kind==="structured") checkTask(n);
        if (n.kind==="retry") {
            const source=doc.nodes.find(p=>p.id===incoming.find(w=>w.in==="item")?.from);
            if (source?.kind!=="structured" || isBatchStage(source) ||
                incoming.find(w=>w.in==="pass")?.from!==source.id || incoming.length!==2 ||
                doc.wires.some(w=>w.from===source.id && w.to!==n.id))
                throw Error("Retry needs Item and Pass from one dedicated per-item typed task");
            const limit=Number(n.values.max ?? 1);
            if (!Number.isInteger(limit) || limit<1 || limit>5) throw Error("Choose 1–5 retries");
        }
        if (n.kind==="spread" && incoming.some(w=>sizes.get(w.from)>1)) throw Error("Unpack one collected list at a time");
        if (n.kind === "qa" && n.repair && !repairTargets(doc,n).some(p => p.id === n.repair))
            throw Error("Clear the repair control on " + n.name + " or restore the original unlocked prompt");
        // Timeline inputs concatenate whole batches in socket order, including
        // scalar clips exactly once. Other nodes zip or broadcast their inputs.
        let clipRows;
        const counts = incoming.map(w => sizes.get(w.from)).filter(x => x > 1);
        let count = counts[0] || 1;
        if (takesClips(n)) {
            clipRows=[];
            const wired=new Map(incoming.map(w=>[w.in,w]));
            for (const port of ports(n).inputs) {
                const wire=wired.get(port.id);
                if (port.type!=="clip") {
                    if (wire && sizes.get(wire.from)>1) throw Error(n.name+" needs one shared "+port.name);
                    continue;
                }
                if (!wire && !n.values[port.id]) continue;
                const length=wire ? sizes.get(wire.from) : 1;
                if (clipRows.length+length>maxLoopRows) throw Error(n.name+" accepts up to "+maxLoopRows+" clips");
                for (let index=0;index<length;index++) clipRows.push({port,index});
            }
            count=clipRows.length;
        } else if (counts.some(x => x !== count)) throw Error(n.name + " needs equal batch sizes");
        let repeats = 1, items;
        if (n.kind === "files" || n.kind === "variants") {
            items = batchLines(n.values.files || n.values.lines);
            count = test ? 1 : items.length;
        }
        if (isLoop(n)) {
            repeats = cast("number",loopCount(n));
            if (n.kind === "each" && !incoming.length) {
                items = batchLines(n.values.item).map(x => cast(n.data.type || "media",x));
                count = items.length;
            }
            if (!Number.isInteger(repeats) || repeats < (n.kind==="whileLoop"?0:1) || repeats * count > maxLoopRows)
                throw Error(n.name+" needs a positive whole count and at most 10,000 output rows");
            if (n.kind === "for") {
                const start = cast("number",n.data.start ?? 1), step = cast("number",n.data.step ?? 1);
                if (!Number.isSafeInteger(start) || !Number.isSafeInteger(step) || !step ||
                    !Number.isSafeInteger(start+(repeats-1)*step)) throw Error("For needs whole numbers and a nonzero step");
            }
            count = test ? 1 : count * Math.max(1,repeats);
        }
        if (n.kind === "qa" && n.repair && count !== sizes.get(incoming.find(w => w.in === "file").from))
            throw Error("One repairable workflow result is required per shot");
        if (!test && !clipRows && isBatchStage(n) && incoming.some(w=>sizes.get(w.from)>1 &&
            (n.kind==="structured" ? w.in==="brief" : !["file","item"].includes(w.in))))
            throw Error("Use one shared brief and reference for "+n.name);
        if ((n.kind==="spread" && !doc.runs[n.id]?.[0]) || incoming.some(w=>unknown.has(w.from))) unknown.add(n.id);
        if (n.kind === "sequence" && count < 2 && !test && !unknown.has(n.id)) throw Error("Sequence QA needs at least two shots");
        const grouped = isBatchStage(n) || n.kind==="spread" || incoming.some(w => aggregate.has(w.from));
        if (grouped) aggregate.add(n.id);
        if (n.kind==="spread") count=Object.keys(doc.runs[n.id] || {}).length || 1;
        sizes.set(n.id, isBatchStage(n) && n.kind!=="sequence" ? 1 : count);
        return { n, count, incoming, grouped, sizes, repeats, items, clipRows };
    });
}

export function retry(doc, n, i) {
    const parent = doc.wires.find(w => w.to === n.id && w.in === "file");
    const upstream = doc.nodes.find(p => p.id === parent?.from);
    const target = upstream && ["qa","approval"].includes(n.kind) ? upstream : n;
    invalidate(doc, target.id, i);
}

// Jobs (prompt id, agent turn, render id) are persisted BEFORE polling. An
// indeterminate submission is never resubmitted without an explicit retry.
export async function execute(doc, host, { test = false, stop = () => false, save = async () => {}, mappings = {} } = {}) {
    const plan = planRun(doc, test);
    for (const {n} of plan) resolveProvider(n,mappings);
    doc.runId ||= uid();
    doc=compile(doc);
    for (const {n, count, incoming, grouped, sizes, repeats, items, clipRows} of plan) {
        if (test && grouped) continue;
        const rows = doc.runs[n.id] ??= {};
        const { inputs } = ports(n);
        const wired=new Map(incoming.map(w=>[w.in,w]));
        const shared=clipRows && inputs.filter(p=>p.type!=="clip");
        const valuesFor = i => {
            const values = {};
            let blocked = false;
            if (!repeats) return skip;
            const sourceIndex = clipRows ? clipRows[i].index : Math.floor(i/repeats);
            for (const p of clipRows ? [...shared,clipRows[i].port] : inputs) {
                const key=clipRows && p.type==="clip" ? "clip" : p.id;
                const w = wired.get(p.id);
                if (!w) {
                    const value=n.values[p.id] ?? p.value;
                    values[key] = items ? items[sourceIndex] : (value==="" && p.required===false ? "" : cast(p.type,value));
                }
                else {
                    const row = doc.runs[w.from]?.[sizes.get(w.from) === 1 ? 0 : sourceIndex];
                    if (row?.state === "skipped" || (row?.branch && row.branch !== w.out)) {
                        if (n.kind === "merge") continue;
                        return skip;
                    }
                    if (row?.state !== "done") { blocked = true; continue; }
                    if (row.out[w.out] == null) throw Error("Missing " + p.name + " for " + n.name);
                    values[key] = cast(p.type, row.out[w.out]);
                }
            }
            if (blocked) return null;
            if (n.kind === "merge" && !Object.keys(values).length) return skip;
            return values;
        };
        const inputsFor = i => {
            const values = valuesFor(i);
            if (values && isBatchStage(n)) {
                const batch = Array.from({length:count}, (_,j) => valuesFor(j));
                if (batch.includes(null)) return null;
                if (batch.every(v => v === skip)) return skip;
                if (batch.includes(skip)) throw Error("Merge branches before "+n.name+" to restore the full sequence");
                if (specFor(n)) values.batchRows=batch;
                else values.files = batch.map(v => v.file);
            }
            return values;
        };
        const provider = resolveProvider(n,mappings);
        if (n.kind==="spread") {
            if (rows[0]) continue;
            const v=valuesFor(0);
            if (!v) continue;
            const list=v===skip ? [] : v.items;
            if (!list.length) rows[0]={state:"skipped",note:"Empty list"};
            else list.forEach((value,i)=>{ rows[i]={state:"done",out:{result:value}}; });
            await save();
            if (list.length>1) {
                if (host.confirmBatch) {
                    const previous=new Map(plan.map(p=>[p.n.id,p.count]));
                    const extra=planRun(doc,test).filter(p=>p.count>previous.get(p.n.id) && !isBatchStage(p.n) &&
                        (modelStages.has(p.n.kind) || p.n.kind==="workflow")).map(p=>p.n.name+" × "+p.count);
                    if (extra.length && !host.confirmBatch(extra)) return "Paused · review expanded batch before resuming";
                }
                return execute(doc,host,{test,stop,save,mappings});
            }
            if (list.length===1) planRun(doc,test);
            continue;
        }
        const jobs = isBatchStage(n) ? 1 : count;
        // Publish all ready rows before waiting so one client can pick up a
        // whole stage. Reuse an attempt after a disconnect, even if the host
        // received the request but its acknowledgement was lost.
        for (let i=0; i<jobs && modelStages.has(n.kind); i++) {
            if (stop()) return "Paused";
            let row = rows[i];
            if (row && (!row.job?.external || row.state !== "running" || row.job.queued)) continue;
            if (!row && provider === "spaces" && n.kind!=="structured") continue;
            const values = inputsFor(i);
            if (!values || values === skip) continue;
            if (!row) {
                row = rows[i] = {state:"running", attempt:uid(), started:Date.now(),
                    job:{external:provider, run:doc.runId, role:n.kind==="structured" ? n.data.role : roles[n.provider] || n.name}};
                await save();
            }
            const job = row.job;
            let plates;
            if (n.kind === "matchmove" || n.kind==="reconstruct") {
                try {
                    if (n.kind==="reconstruct") plates=await host.previews(values.cameras,stop);
                    else plates = await host.matchmove(values.files,n.data,job,save,stop);
                    if (stop()) return "Paused";
                } catch (e) {
                    row.state = "error";
                    row.note = String(e.message || e);
                    row.finished = Date.now();
                    await save();
                    continue;
                }
            }
            await host.enqueue({id:row.attempt, run:job.run, name:doc.name, stage:n.name, kind:specFor(n)?.task || n.kind,
                shot:i+1, provider:job.external, role:job.role, brief:values.brief, reference:values.reference,
                ...(n.kind==="structured" ? taskPacket(n,values,values.batchRows) : plates ? {plates} : {files:values.files || (values.file ? [values.file] : [])})});
            job.queued = true;
            await save();
        }
        for (let i=0; i<jobs; ++i) {
            if (stop()) return "Paused";
            const old = rows[i];
            if (old && old.state !== "pending" && (old.state !== "running" || !old.job)) continue;
            const values = inputsFor(i);
            if (!values) continue;
            if (values === skip) {
                const end = n.kind === "sequence" ? count : i+1;
                for (let j=i; j<end; j++) rows[j] = {state:"skipped",note:"Inactive branch"};
                continue;
            }
            const row = rows[i] = old?.state === "running" ? old : { state:"running", attempt:uid(), started:Date.now() };
            if (old?.retries) row.retries=old.retries;
            if (old?.repair) {
                row.repair = old.repair;
                values[row.repair.key] = row.repair.prompt;
            }
            // Lists and approval rows have no external side effects. Write the
            // whole stage once instead of serializing a growing batch per row.
            if (!localStages.has(n.kind) && specFor(n)?.execution!=="local") await save();
            const checkpoint = async job => { row.job = job; await save(); };
            // A transport failure leaves a resumable external job. It never
            // selects the internal provider as a fallback.
            let delegated;
            if (row.job?.external) {
                delegated = await host.collect(row.attempt, stop);
                if (stop()) return "Paused · external requests stay open";
                if (!delegated) throw Error("No result from external reviewer");
            }
            try {
                let out;
                if (specFor(n)) {
                    if (n.kind==="retry" && !values.pass) {
                        const parent=doc.runs[incoming.find(w=>w.in==="item").from];
                        const retries=rows[i].retries || [];
                        if (retries.length<values.max) {
                            retries.push(parent[i].attempt);
                            delete parent[i];
                            rows[i]={state:"pending",retries};
                            await save();
                            return execute(doc,host,{test,stop,save,mappings});
                        }
                    }
                    out=await executeOperation({n,v:values,batch:values.batchRows,row,checkpoint,host,delegated,i,stop});
                    if (out===undefined && stop()) return "Paused";
                    if (!out) throw Error("No result for "+n.name);
                } else if (valueKinds.has(n.kind)) out = {result:evaluateValue(n,values)};
                else if (n.kind === "files" || n.kind === "variants") out = {result:items[i]};
                else if (n.kind === "for") {
                    out = {result:Number(n.data.start ?? 1)+i*Number(n.data.step ?? 1),index:i+1};
                } else if (n.kind === "each") {
                    const j = Math.floor(i/repeats);
                    out = {result:values.item,index:j+1,repeat:i%repeats+1};
                } else if (n.kind === "if") {
                    const testValue = incoming.some(w => w.in === "test") ? values.test : values.test || values.item;
                    row.branch = matches(n.data.operator ?? "equals",String(testValue),String(n.data.target ?? "")) ? "then" : "else";
                    out = {[row.branch]:values.item};
                } else if (n.kind === "merge") {
                    if (Object.keys(values).length !== 1) throw Error("Merge expects exactly one active branch per row");
                    out = {result:values.then ?? values.else};
                } else if (n.kind === "image") out = {result:values.file};
                else if (n.kind === "text") out = {result:values.text};
                else if (n.kind === "approval") {
                    row.state = "waiting";
                    row.note = values.note;
                    out = {result:values.file};
                } else if (n.kind === "qa" || n.kind === "sequence") {
                    const files = values.files || [values.file];
                    const r = delegated || await host.review(files, values.brief, values.reference);
                    if (n.kind === "qa" && n.repair && r.state === "failed" && !stop()) {
                        const parent = doc.nodes.find(p => p.id === incoming.find(w => w.in === "file").from);
                        const original = doc.runs[parent.id][i];
                        if (!original.repair) {
                            const p = repairTargets(doc,n).find(p => p.id === n.repair);
                            const fixes = r.windows.flatMap(w => w.checks.filter(c => c.result === "fail")
                                .map(c => [c.criterion,c.note].filter(Boolean).join(" — ")));
                            const prompt = (parent.values[p.id] ?? p.value) + "\nCorrect these review findings: " +
                                (fixes.join(". ") || r.summary);
                            // Persist the original and the one-shot correction before another paid job.
                            doc.runs[parent.id][i] = {state:"pending",repair:{original,review:r,key:p.id,prompt}};
                            delete rows[i];
                            await save();
                            // Re-enter the normal executor. Existing successful rows are checkpointed.
                            return execute(doc,host,{test,stop,save,mappings});
                        }
                    }
                    row.state = r.state === "passed" ? "done" : r.state === "failed" ? "failed" : "unavailable";
                    if (n.kind === "sequence") {
                        // Keep the full decision in row one. Other rows share
                        // its attempt ID and only carry notes on their cuts.
                        row.review = r;
                        for (let j=0; j<count; j++) {
                            const windows = (r.windows || []).filter(w => w.first <= j+1 && j+1 <= w.last);
                            const note = windows.map(w => w.summary).join("\n") || r.summary;
                            const item = rows[j] = j === 0 ? row : {state:row.state,attempt:row.attempt,started:row.started};
                            item.note = note;
                            item.out = {result:files[j], report:report({summary:note,windows})};
                            item.finished = Date.now();
                        }
                        out = row.out;
                    } else {
                        row.note = r.summary;
                        row.review = r;
                        out = {result:values.file, report:report(r)};
                    }
                } else if (n.kind === "matchmove") {
                    if (!delegated?.scene) throw Error(delegated?.summary || "No alignment returned by the MCP client");
                    const {path,report} = await host.saveMatchmove(delegated.scene,row.attempt,row.job.solves);
                    row.note = report;
                    out = {result:path};
                } else if (n.kind === "buildScene") {
                    if (!delegated?.scene) throw Error(delegated?.summary || "No scene returned by the MCP client");
                    out = {result:await host.saveScene(delegated.scene,row.attempt,values.file)};
                } else if (n.kind === "agent" && delegated) {
                    if (!delegated.reply) throw Error(delegated.summary || "Agent task unavailable");
                    out = {result:delegated.reply};
                } else {
                    out = await host.run(n, values, row, checkpoint, i);
                }
                if (row.state === "running") row.state = "done";
                row.out = out;
                row.finished = Date.now();
            } catch (e) {
                row.state = ["qa","sequence"].includes(n.kind) ? "unavailable" : "error";
                row.note = String(e.message || e);
                if (row.state === "unavailable") {
                    const files = values.files || [values.file];
                    files.forEach((result,j) => rows[n.kind === "sequence" ? j : i] =
                        {...row, out:{result,report:row.note}});
                }
            }
            if (!localStages.has(n.kind) && specFor(n)?.execution!=="local") await save();
        }
        if (localStages.has(n.kind) || specFor(n)?.execution==="local" || Object.values(rows).some(r => r.state === "skipped")) await save();
    }
    const blocked = plan.some(({n,grouped,count,sizes}) => !(test && grouped) &&
        Array.from({length:sizes.get(n.id) || count},(_,i) => doc.runs[n.id]?.[i]?.state).some(s => s !== "done" && s !== "skipped"));
    return blocked ? "Needs attention" : test ? "Test complete · group stages skipped" : "Complete";
}

export function approve(doc, n, index) {
    const rows = doc.runs[n.id];
    const row = rows?.[index];
    if (!row?.out || !["waiting","failed","unavailable"].includes(row.state)) throw Error("Nothing to approve");
    for (const r of Object.values(rows)) if (r.attempt === row.attempt) {
        r.decision = { was:r.state, at:Date.now() };
        r.state = "done";
    }
}

// Explicit warm start. Keep completed ancestors of Cache nodes only, never
// pending tasks, manual decisions or the results of review gates.
export function cachedRuns(graph) {
    const doc=compile(graph), keep={}, seen=new Set();
    function visit(id) {
        if (seen.has(id)) return !!keep[id];
        seen.add(id);
        const n=doc.nodes.find(p=>p.id===id);
        const rows=doc.runs[id];
        if (!rows || !Object.keys(rows).length || ["qa","sequence","approval","gate","retry"].includes(n.kind) ||
            Object.values(rows).some(r=>r.state!=="done" || r.decision)) return false;
        if (!doc.wires.filter(w=>w.to===id).every(w=>visit(w.from))) return false;
        keep[id]=rows;
        return true;
    }
    for (const n of doc.nodes) if (n.kind==="cache") visit(n.id);
    return keep;
}
