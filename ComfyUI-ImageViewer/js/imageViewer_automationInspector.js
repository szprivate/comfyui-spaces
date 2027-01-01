import {agentInputs,agentOutputs,permissions,presets,presetData} from "./imageViewer_automationRegistry.js";
import {builtins,uid} from "./imageViewer_automationModel.js";

export function taskControls(n,g,{inspector,choice,div,field,button,toggle,changed,updateValue,confirm}) {
    const d=n.data;
    const wired=(p,output)=>g.wires.some(w=>output ? w.from===n.id && w.out===p.id : w.to===n.id && w.in===p.id);
    const sync=()=>{
        n.exposed=["brief",...d.inputs.map(p=>p.id)];
        n.outputs=d.outputs.map(p=>p.id);
        changed(n);
    };
    const options=Object.fromEntries(Object.entries(presets).map(([k,[name]])=>[k,name]));
    const active=Object.keys(presets).find(key=>JSON.stringify(presetData(key))===JSON.stringify(d)) || "custom";
    const preset=choice("Preset",{custom:"Custom",...options},active,key=>{
        preset.lastChild.value=active;
        if (key==="custom") return;
        if (g.wires.some(w=>w.from===n.id || w.to===n.id)) throw Error("Disconnect the task before replacing its ports");
        if (!confirm("Replace this task’s instructions, ports and capabilities?")) return;
        if (n.name===builtins.structured[0] || n.name===d.role) n.name=options[key];
        Object.assign(d,presetData(key)); n.values={}; n.locked=[]; sync();
    });
    inspector.append(preset,field("Task role",d.role,value=>updateValue(d,"role",value.trim() || "Artist")),
    choice("Execution",{one:"Per item",batch:"Once per collection"},d.batch?"batch":"one",value=>{
        d.batch=value==="batch"; changed(n);
    }));
    for (const [label,output,rows,types] of [["Input",false,d.inputs,agentInputs],["Output",true,d.outputs,agentOutputs]]) {
        inspector.append(div("heading",label+"s"));
        rows.forEach((p,i)=>{
            const name=field(label+" "+(i+1),p.name,value=>{
                if (!value.trim()) throw Error("Enter a port name");
                p.name=value.trim(); sync();
            });
            const select=choice(label+" type "+(i+1),types,p.type,value=>{
                p.type=value; delete n.values[p.id]; sync();
            });
            const remove=button("Remove "+label.toLowerCase(),()=>{
                rows.splice(i,1); delete n.values[p.id]; sync();
            });
            if (wired(p,output)) {
                select.lastChild.disabled=true;
                remove.disabled=true;
                remove.title="Disconnect this port to change its type or remove it";
            }
            if (output && rows.length===1) remove.disabled=true;
            const row=div("port-control");
            row.append(name,select,remove); inspector.append(row);
        });
        inspector.append(button("Add "+label.toLowerCase(),()=>{
            if (d.inputs.length+d.outputs.length>=32) throw Error("Up to 32 ports");
            rows.push({id:"p"+uid().replace(/-/g,"").slice(0,12),name:label+" "+(rows.length+1),type:"text"});
            sync();
        }));
    }
    inspector.append(div("heading","Allowed capabilities"),div("muted","The agent returns data. Connected nodes perform edits. No shell, filesystem or workflow tools are granted."));
    for (const [id,label] of Object.entries(permissions)) inspector.append(toggle(label,d.permissions.includes(id),on=>{
        d.permissions=on?[...d.permissions,id]:d.permissions.filter(k=>k!==id);
        changed(n);
    }));
}

export function groupControls(n,g,{inspector,div,button,field,toggle,choice,changed,open,save,inputs,outputs,agents,providers,roles}) {
    inspector.append(div("muted",n.data.nodes.length+" nodes · v"+n.data.version+" · Double-click the header to expand."),
        button("Expand and edit",open,"go"),button("Save to library",()=>save(false)),button("Publish to team",()=>save(true)));
    for (const agent of agents) {
        const choices={...providers,...Object.fromEntries(Object.entries(roles).map(([k,v])=>[k,"Role · "+v]))};
        if (!["agent","qa","sequence","structured"].includes(agent.kind)) delete choices.spaces;
        if (!["agent","qa","sequence"].includes(agent.kind)) delete choices["codex-cli"];
        inspector.append(choice(agents.length===1?"Agent":agent.name,choices,agent.provider || "spaces",value=>{
            agent.provider=value; changed(n);
        }));
    }
    const doc=inspector.ownerDocument;
    const details=doc.createElement("details"), summary=doc.createElement("summary");
    const redraw=(reset)=>{
        changed(reset?n:undefined);
        const next=inspector.querySelector("details");
        if (next) next.open=true;
    };
    summary.textContent="Expose ports & parameters"; details.append(summary);
    for (const [ports,output] of [[inputs,false],[outputs,true]]) for (const p of ports) {
        const list=output?n.outputs:n.exposed;
        const label=(output?"Out · ":"In · ")+p.name;
        const control=toggle(label,list.includes(p.id),on=>{
            const reset=!output && !on && Object.hasOwn(n.values,p.id);
            if (on) list.push(p.id);
            else { list.splice(list.indexOf(p.id),1); delete n.values[p.id]; }
            redraw(reset);
        });
        if (g.wires.some(w=>output ? w.from===n.id && w.out===p.id : w.to===n.id && w.in===p.id))
            control.querySelector("input").disabled=true;
        details.append(control);
        if (list.includes(p.id)) details.append(field("Label",p.name,value=>{
            (n.data.labels??={})[p.id]=value.trim(); redraw(false);
        }));
    }
    inspector.append(details);
}
