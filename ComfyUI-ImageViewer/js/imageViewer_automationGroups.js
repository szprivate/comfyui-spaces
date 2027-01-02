// A subgraph is a portable snapshot. Its interface is derived from real child
// ports, never an arbitrary property path. Execution expands a copy into the
// existing scheduler so approval, retries and resumable jobs keep their IDs.
import {specFor} from "./imageViewer_automationRegistry.js";
import {make,uid,ports,order,copy,typedLogic} from "./imageViewer_automationModel.js";

const key = (node,port) => JSON.stringify([node.id,port.id]);
export function groupPorts(data) {
    const {nodes,wires} = data;
    const inputs=[],outputs=[];
    for (const n of nodes) {
        const spec = ports(n);
        for (const p of spec.inputs) {
            if (n.locked.includes(p.id) || wires.some(w=>w.to===n.id && w.in===p.id)) continue;
            const id = key(n,p);
            const value = n.values[p.id] ?? p.value;
            inputs.push({...p,id,value,show:!value && value!==false && value!==0,
                name:data.labels?.[id] || n.name+" · "+p.name});
        }
        for (const p of spec.outputs) {
            const id = key(n,p);
            outputs.push({...p,id,name:data.labels?.[id] || n.name+" · "+p.name,
                show:!wires.some(w=>w.from===n.id && w.out===p.id)});
        }
    }
    return {name:"Subgraph",inputs,outputs};
}

// Grouping changes presentation only. Rename checkpoints, including nested
// ones, without discarding paid work or resubmitting a pending handoff.
function moveRows(doc,source,destination) {
    for (const id of Object.keys(doc.runs)) if (id===source || id.startsWith(source+"~")) {
        doc.runs[destination+id.slice(source.length)]=doc.runs[id];
        delete doc.runs[id];
    }
}
// A temporary editing session. Re-grouping the same members restores the
// public interface even though expansion allocated new child IDs.
const editingGroups=new WeakMap();
function restoreInterface(group,session,wires) {
    const {name,version,inputs,outputs,labels}=session;
    const available=groupPorts(group.data);
    const keep=(list,ports,side,end)=>ports.filter(p=>list.includes(p.id) ||
        wires.some(w=>w[side]===group.id && w[end]===p.id)).map(p=>p.id);
    group.name=name;
    group.data.version=version;
    group.data.labels=labels;
    group.exposed=keep(inputs,available.inputs,"to","in");
    group.outputs=keep(outputs,available.outputs,"from","out");
    if (!group.outputs.length) group.outputs=available.outputs.filter(p=>p.show).map(p=>p.id);
}
export function collapse(doc,ids,name) {
    const inside = n=>ids.has(n.id);
    const nodes = doc.nodes.filter(inside);
    if (!nodes.length) throw Error("Select the nodes to group");
    const x=Math.min(...nodes.map(n=>n.x)), y=Math.min(...nodes.map(n=>n.y));
    const internal = doc.wires.filter(w=>ids.has(w.from) && ids.has(w.to));
    const group = make("group",{version:1,nodes:nodes.map(n=>({...n,x:n.x-x,y:n.y-y})),wires:internal},name || "Subgraph");
    group.x=x; group.y=y;
    const wires=doc.wires.filter(w=>!internal.includes(w)).map(w=>{
        if (ids.has(w.from)) {
            const port=JSON.stringify([w.from,w.out]);
            if (!group.outputs.includes(port)) group.outputs.push(port);
            return {...w,from:group.id,out:port};
        }
        if (ids.has(w.to)) {
            const port=JSON.stringify([w.to,w.in]);
            if (!group.exposed.includes(port)) group.exposed.push(port);
            return {...w,to:group.id,in:port};
        }
        return w;
    });
    const session=editingGroups.get(nodes[0]);
    if (!name && session?.size===nodes.length && nodes.every(n=>editingGroups.get(n)===session))
        restoreInterface(group,session,wires);
    const next = doc.nodes.filter(n=>!inside(n)).concat(group);
    order({nodes:next,wires},false);
    for (const n of nodes) moveRows(doc,n.id,group.id+"~"+n.id);
    doc.nodes=next; doc.wires=wires;
    return group;
}

function unpack(doc,group,editing) {
    const {nodes,wires}=copy(group.data);
    order({nodes,wires},false);
    const index=new Map(nodes.map(n=>[n.id,n]));
    for (const id of group.exposed) {
        const [child,port]=JSON.parse(id);
        const n=index.get(child);
        if (!n) throw Error("Missing subgraph input");
        if (Object.hasOwn(group.values,id)) n.values[port]=group.values[id];
        if (group.locked.includes(id) && !n.locked.includes(port)) n.locked.push(port);
    }
    for (const n of nodes) {
        n.id=editing ? uid() : group.id+"~"+n.id;
        n.x+=group.x; n.y+=group.y;
        if (!editing) n.name=group.name+" / "+n.name;
    }
    const remap = (w,side,end)=>{
        if (w[side]!==group.id) return;
        const [child,port]=JSON.parse(w[end]);
        w[side]=index.get(child).id; w[end]=port;
    };
    const external=doc.wires.map(w=>{
        const next={...w};
        remap(next,"from","out"); remap(next,"to","in");
        return next;
    });
    const next=doc.nodes.flatMap(n=>n.id===group.id ? nodes : [n]);
    const links=external.concat(wires.map(w=>({...w,from:index.get(w.from).id,to:index.get(w.to).id})));
    if (editing) {
        order({nodes:next,wires:links},false);
        for (const [id,n] of index) moveRows(doc,group.id+"~"+id,n.id);
        const dx=Math.max(...nodes.map(n=>n.x))-group.x;
        for (const n of doc.nodes) if (n.x>group.x) n.x+=dx;
    }
    doc.nodes=next; doc.wires=links;
    return nodes;
}
export function expand(doc,n) {
    const nodes=unpack(doc,n,true);
    const ids=new Map(n.data.nodes.map((child,i)=>[child.id,nodes[i].id]));
    const translated=key=>{
        const [id,port]=JSON.parse(key);
        return JSON.stringify([ids.get(id),port]);
    };
    const labels={};
    for (const id of [...n.exposed,...n.outputs])
        if (n.data.labels?.[id]) labels[translated(id)]=n.data.labels[id];
    const session={size:nodes.length,name:n.name,version:n.data.version,labels,
        inputs:n.exposed.map(translated),outputs:n.outputs.map(translated)};
    for (const child of nodes) editingGroups.set(child,session);
    return nodes;
}

export function checkTree(nodes,level=0,budget={left:2000}) {
    if (!Array.isArray(nodes) || level>12 || (budget.left-=nodes.length)<0) throw Error("Subgraph exceeds 12 levels or 2,000 nodes");
    for (const n of nodes) {
        if (!/^[a-z0-9-]+$/i.test(n.id) || Object.hasOwn(Object.prototype,n.id) ||
            !Number.isFinite(n.x) || !Number.isFinite(n.y)) throw Error("Invalid node");
        if (n.kind==="group") checkTree(n.data.nodes,level+1,budget);
    }
}
// Saved graphs can expose an old Shot input through several nested groups.
// Remap only those input IDs, leaving shot numbers, user labels and files alone.
export function upgradeClips(doc) {
    checkTree(doc.nodes);
    function upgrade({nodes,wires}) {
        const renamed=new Map();
        for (const n of nodes) {
            if (n.kind==="makeShot") {
                n.kind="createClip";
                if (n.name==="Make shot") n.name="Create clip";
            }
            if (n.kind==="shotFile") {
                n.kind="clipFile";
                if (n.name==="Shot media") n.name="Clip media";
            }
            if (n.kind==="trim" && n.name==="Trim shot") n.name="Trim clip";
            if ((typedLogic.has(n.kind) || specFor(n)?.typed) && n.data.type==="shot") n.data.type="clip";
            if (n.kind==="structured") for (const p of n.data.inputs) {
                if (p.type==="shot") p.type="clip";
                if (p.type==="list:shot") p.type="list:clip";
            }
            const inputs=n.kind==="group" ? upgrade(n.data) :
                ["trim","clipFile","timeline","append"].includes(n.kind) ? [["shot","clip"]] : [];
            for (const [from,to] of inputs) {
                if (!n.exposed.includes(from) && !n.locked.includes(from) && !Object.hasOwn(n.values,from)
                    && !(n.kind==="group" && Object.hasOwn(n.data.labels || {},from))) continue;
                for (const list of [n.exposed,n.locked]) {
                    const i=list.indexOf(from);
                    if (i>=0) list[i]=to;
                }
                for (const values of [n.values,n.kind==="group" && n.data.labels]) {
                    if (!values || !Object.hasOwn(values,from)) continue;
                    values[to]=values[from];
                    delete values[from];
                }
                renamed.set(JSON.stringify([n.id,from]),JSON.stringify([n.id,to]));
            }
        }
        for (const w of wires) {
            const target=renamed.get(JSON.stringify([w.to,w.in]));
            if (target) w.in=JSON.parse(target)[1];
        }
        return renamed;
    }
    upgrade(doc);
}

export function compile(doc) {
    if (!doc.nodes.some(n=>n.kind==="group")) return doc;
    checkTree(doc.nodes);
    order(doc,false);
    const flat={...doc};
    let group;
    while ((group=flat.nodes.find(n=>n.kind==="group"))) unpack(flat,group,false);
    return flat;
}

export function published(group,version) {
    if (group.kind!=="group") throw Error("Choose a subgraph");
    const node=copy(group);
    node.data.version=version;
    checkTree([node]);
    compile({nodes:[node],wires:[]});
    return {id:uid(),name:node.name,version,node};
}
