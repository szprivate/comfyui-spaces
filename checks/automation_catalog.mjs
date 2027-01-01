// Bundle the browser registry with agenty_core for standalone MCP installs.
// Run with --check in CI to catch stale or missing descriptors.
import {readFileSync,writeFileSync} from "node:fs";
import {registry,itemTypes,agentInputs,agentOutputs,permissions} from "../ComfyUI-ImageViewer/js/imageViewer_automationRegistry.js";
import {builtins,isBatchStage} from "../ComfyUI-ImageViewer/js/imageViewer_automationModel.js";
import {modelStages} from "../ComfyUI-ImageViewer/js/imageViewer_automationRun.js";
import {operations} from "../ComfyUI-ImageViewer/js/imageViewer_automationOperations.js";
import {viewerOperations} from "../ComfyUI-ImageViewer/js/imageViewer_automationViewer.js";
const viewer=viewerOperations({});
const nodes={};
for (const [id,[name,inputs,outputs]] of Object.entries(builtins)) {
    if (["image","text","group","buildScene","matchmove"].includes(id)) continue;
    const def=registry[id];
    if (def?.execution==="viewer" && !viewer[id]) throw Error("No viewer adapter for "+id);
    if (def?.execution==="local" && !operations[id] && !def.spread) throw Error("No executor for "+id);
    nodes[id]=def || {id,name,inputs,outputs,category:"Built-in",batch:isBatchStage({kind:id}),
        execution:modelStages.has(id)?"agent":id==="edit"?"viewer":"local"};
}
for (const [id,name] of Object.entries({workflow:"ComfyUI workflow or App",scene:"3D scene",motion:"Motion",comp:"Comp",group:"Automation subgraph"}))
    nodes[id]={id,name,category:"Snapshots",execution:id==="group"?"expand":"viewer",dynamicPorts:true};
nodes.structured={...nodes.structured,dynamicPorts:true};
const path=new URL("../agentY-core/agenty_core/automation_catalog.json",import.meta.url);
const lines=Object.entries(nodes).map(([k,v])=>JSON.stringify(k)+":"+JSON.stringify(v));
const data=JSON.stringify({version:1,itemTypes,agentInputs,agentOutputs,permissions}).slice(0,-1)+
    ',\n"nodes":{\n'+lines.join(",\n")+"\n}}\n";
if (process.argv.includes("--check")) {
    if (data!==readFileSync(path,"utf8")) throw Error("Regenerate with node checks/automation_catalog.mjs");
} else writeFileSync(path,data);
console.log(Object.keys(nodes).length+" Automation capabilities verified");
