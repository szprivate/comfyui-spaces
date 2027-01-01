// File batches are zipped in editorial order. A scalar (e.g. the look reference)
// broadcasts. Barriers require every upstream shot, including on resume.
import { cast, order, ports, uid, invalidate } from "./imageViewer_automationModel.js";

const shots = s => s.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
const barrier = n => n.kind === "sequence" || n.kind === "edit";
const localStages = new Set(["files","variants","image","text","approval"]);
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
    const sizes = new Map(), aggregate = new Set();
    return order(doc).map(n => {
        const incoming = doc.wires.filter(w => w.to === n.id);
        if (n.kind === "qa" && n.repair && !repairTargets(doc,n).some(p => p.id === n.repair))
            throw Error("Clear the repair control on " + n.name + " or restore the original unlocked prompt");
        const counts = incoming.map(w => sizes.get(w.from)).filter(x => x > 1);
        let count = counts[0] || 1;
        if (counts.some(x => x !== count)) throw Error(n.name + " needs equal batch sizes");
        if (n.kind === "files" || n.kind === "variants") {
            count = test ? 1 : shots(n.values.files || n.values.lines).length;
        }
        if (n.kind === "qa" && n.repair && count !== sizes.get(incoming.find(w => w.in === "file").from))
            throw Error("One repairable workflow result is required per shot");
        if (!test && n.kind === "sequence" && incoming.some(w => w.in !== "file" && sizes.get(w.from) > 1))
            throw Error("Use one shared brief and reference for sequence review");
        if (n.kind === "sequence" && count < 2 && !test) throw Error("Sequence QA needs at least two shots");
        const grouped = barrier(n) || incoming.some(w => aggregate.has(w.from));
        if (grouped) aggregate.add(n.id);
        sizes.set(n.id, n.kind === "edit" ? 1 : count);
        return { n, count, incoming, grouped, sizes };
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
export async function execute(doc, host, { test = false, stop = () => false, save = async () => {} } = {}) {
    const plan = planRun(doc, test);
    for (const {n, count, incoming, grouped, sizes} of plan) {
        if (test && grouped) continue;
        const rows = doc.runs[n.id] ??= {};
        const { inputs } = ports(n);
        const valuesFor = i => {
            const values = {};
            for (const p of inputs) {
                const w = incoming.find(w => w.in === p.id);
                if (!w) values[p.id] = cast(p.type, n.values[p.id] ?? p.value);
                else {
                    const row = doc.runs[w.from]?.[sizes.get(w.from) === 1 ? 0 : i];
                    if (row?.state !== "done") return null;
                    if (row.out[w.out] == null) throw Error("Missing " + p.name + " for " + n.name);
                    values[p.id] = cast(p.type, row.out[w.out]);
                }
            }
            return values;
        };
        for (let i=0; i<(barrier(n) ? 1 : count); ++i) {
            if (stop()) return "Paused";
            const old = rows[i];
            if (old && old.state !== "pending" && (old.state !== "running" || !old.job)) continue;
            const values = valuesFor(i);
            if (!values) continue;
            if (barrier(n)) {
                const batch = Array.from({length:count}, (_,j) => valuesFor(j));
                if (batch.includes(null)) continue;
                values.files = batch.map(v => v.file);
            }
            const row = rows[i] = old?.state === "running" ? old : { state:"running", attempt:uid(), started:Date.now() };
            if (old?.repair) {
                row.repair = old.repair;
                values[row.repair.key] = row.repair.prompt;
            }
            // Lists and approval rows have no external side effects. Write the
            // whole stage once instead of serializing a growing batch per row.
            if (!localStages.has(n.kind)) await save();
            const checkpoint = async job => { row.job = job; await save(); };
            try {
                let out;
                if (n.kind === "files" || n.kind === "variants") out = {result:shots(values.files || values.lines)[i]};
                else if (n.kind === "image") out = {result:values.file};
                else if (n.kind === "text") out = {result:values.text};
                else if (n.kind === "approval") {
                    row.state = "waiting";
                    row.note = values.note;
                    out = {result:values.file};
                } else if (n.kind === "qa" || n.kind === "sequence") {
                    const files = values.files || [values.file];
                    const r = await host.review(files, values.brief, values.reference);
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
                            return execute(doc,host,{test,stop,save});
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
            if (!localStages.has(n.kind)) await save();
        }
        if (localStages.has(n.kind)) await save();
    }
    const blocked = plan.some(({n,grouped,count,sizes}) => !(test && grouped) &&
        Array.from({length:sizes.get(n.id) || count},(_,i) => doc.runs[n.id]?.[i]?.state).some(s => s !== "done"));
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
