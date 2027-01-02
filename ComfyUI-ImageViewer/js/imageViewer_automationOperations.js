// Synchronous data operations. Never evaluate script or follow property paths.
import {cast} from "./imageViewer_automationModel.js";
import {permissions,specFor} from "./imageViewer_automationRegistry.js";
const result = value => ({result:value});
function get(record,k) {
    if (!record || !Object.hasOwn(record,k)) throw Error("Missing field "+k);
    return record[k];
}
const string = value => typeof value==="string" ? value : JSON.stringify(value);
export const operations = {
    collect:({batch})=>result(batch.map(v=>v.item)),
    listItem:({v})=>{
        if (v.index<1 || v.index>v.items.length) throw Error("Item number outside list");
        return result(v.items[v.index-1]);
    },
    filterList:({v})=>result(v.items.filter(x=>string(x).includes(v.contains))),
    sortList:({v})=>{
        const key=x=>string(v.key ? get(x,v.key) : x);
        return result(v.items.slice().sort((a,b)=>key(a).localeCompare(key(b),undefined,{numeric:true})*(v.direction==="ascending"?1:-1)));
    },
    parseJSON:({v})=>result(JSON.parse(v.source)),
    dictionary:({v})=>result({[v.key]:v.value}),
    table:({v})=>{
        const [header,...lines]=v.source.trim().split(/\r?\n/);
        const names=header.split("\t");
        if (!lines.length || names.some(k=>!k.trim()) || new Set(names).size!==names.length) throw Error("Use unique headers followed by rows");
        return result(lines.map(line=>{
            const cells=line.split("\t");
            if (cells.length!==names.length) throw Error("Unequal column counts");
            return Object.fromEntries(names.map((k,i)=>[k,cells[i]]));
        }));
    },
    getField:({v})=>result(string(get(v.data,v.key))),
    formatData:({v})=>result(JSON.stringify(v.item,null,2)),
    asType:({n,v})=>result(cast(n.data.type || "media",v.data)),
    readReport:({v})=>{
        if (typeof v.data.pass!=="boolean") throw Error("Use a report containing a Pass verdict");
        return {result:v.data.summary,pass:v.data.pass};
    },
    readBrief:({v})=>({result:v.data.description,criteria:v.data.criteria}),
    makeBrief:({v})=>result({...v}),
    makeGrade:({v})=>result({...v}),
    transform:({v})=>{
        if (!(v.scale>0)) throw Error("Scale must be positive");
        return result({position:[v.x,v.y,v.z],rotation:[v.rx,v.ry,v.rz],scale:[v.scale,v.scale,v.scale]});
    },
    checkpoint:({v})=>result(v.item),
    cache:({v})=>result(v.item),
    retry:({v,row})=>{
        if (!v.pass) {
            row.state="waiting";
            row.note="Retry limit reached. Check the last result before continuing.";
        }
        return result(v.item);
    },
    notify:({v,row,host})=>{ row.note=v.message; host.notify?.(v.message); return result(v.item); },
    gate:({v,row})=>{
        if (!v.pass) row.state="waiting";
        row.note=v.note || (v.pass?"Passed":"Review required");
        return result(v.item);
    },
    switchValue:({v})=>result(v.condition?v.yes:v.no),
    whileLoop:({v,i})=>result(v.start+i*v.step),
};

export function checkTask(n) {
    const allowed=n.data.permissions;
    if (!Array.isArray(allowed) || allowed.some(p=>!Object.hasOwn(permissions,p))) throw Error("Check task capabilities");
    for (const p of n.data.inputs) {
        if (["media","mask"].includes(p.type.replace(/^list:/,"")) && !allowed.includes("inspect")) throw Error("Enable Inspect attached media or remove "+p.name);
    }
    for (const p of n.data.outputs) {
        const type=p.type.replace(/^list:/,"");
        const needed=type==="placements"?"transform":type;
        if (Object.hasOwn(permissions,needed) && !allowed.includes(needed)) throw Error("Enable "+permissions[needed]);
    }
}
export function taskPacket(n,values,batch) {
    checkTask(n);
    const files=[],inputs={};
    const safeValue=(p,x)=>{
        if (p.type.startsWith("list:")) return x.map(value=>safeValue({...p,type:p.type.slice(5)},value));
        if (p.type==="media" || p.type==="mask") return {image:files.push(x)};
        if (p.type==="camera") {
            const {name,frames,width,height,mode,rms,fov,landmarks}=x;
            return {name,frames,width,height,mode,rms,fov,landmarks};
        }
        if (["scene","comp","cut","motion"].includes(p.type)) return {document:x.split(/[\\/]/).pop()};
        if (["tracks","clip"].includes(p.type)) {
            const {path,file,plate,...info}=x;
            if (plate) {
                const {name,width,height,frames,fps}=plate;
                info.plate={name,width,height,frames,fps};
            }
            return info;
        }
        return x;
    };
    for (const p of n.data.inputs) inputs[p.id]=n.data.batch ? batch.map(row=>safeValue(p,row[p.id])) : safeValue(p,values[p.id]);
    return {files,contract:{inputs,ports:n.data.inputs,outputs:n.data.outputs,permissions:n.data.permissions,
        batch:!!n.data.batch,role:n.data.role}};
}

export async function executeOperation(ctx) {
    const {n,host,delegated,row}=ctx;
    const spec=specFor(n);
    if (spec.execution==="local") return operations[n.kind](ctx);
    if (spec.execution==="agent") {
        if (!delegated || delegated.state==="unavailable") throw Error(delegated?.summary || "No task result");
        if (n.kind==="structured") {
            if (!delegated.values) throw Error("Missing typed task result");
            return Object.fromEntries(n.data.outputs.map(p=>[p.id,cast(p.type,get(delegated.values,p.id))]));
        }
        if (!delegated.scene) throw Error("Missing layout");
        const {placements,...layout}=delegated.scene;
        if (n.kind==="draftScene") layout.reference=ctx.v.file;
        return placements ? {result:layout,placements} : result(layout);
    }
    const job=row.job ||= {};
    return host.operation({...ctx,job,save:()=>ctx.checkpoint(job)});
}
