// The editor keeps the artist's marker and its links. Only the API copy
// submitted for one iteration gets a real loader with the supplied file.
export const placeholders = {
    SpacesAutomationImage: ["Image","LoadImage","image"],
    SpacesAutomationVideo: ["Video","LoadVideo","file"],
    SpacesAutomationAudio: ["Audio","LoadAudio","audio"],
    SpacesAutomationMask: ["Mask","LoadImageMask","image"],
};

export function placeholderPort(node,id) {
    if (!Object.hasOwn(placeholders,node.class_type)) return null;
    const [label,,key]=placeholders[node.class_type];
    if (typeof node.inputs.name!=="string") throw Error("Set a fixed name on Automation "+label+" Input");
    return {id:JSON.stringify([id,key]), name:node.inputs.name.trim() || label,
        type:"media",value:"",show:true,required:true,placeholder:node.class_type,
        path:["graph",id,"inputs",key]};
}

export function bindPlaceholders(graph) {
    for (const [id,node] of Object.entries(graph)) {
        const port=placeholderPort(node,id);
        if (!port) continue;
        const [,loader,key]=placeholders[node.class_type];
        const file=node.inputs[key];
        if (typeof file!=="string" || !file.trim()) throw Error("Supply media for "+port.name);
        node.class_type=loader;
        node.inputs=loader==="LoadImageMask" ? {image:file,channel:"red"} : {[key]:file};
    }
}

export function blankCanvas() {
    return {version:0.4,last_node_id:0,last_link_id:0,nodes:[],links:[],groups:[],config:{},extra:{}};
}
// Dragging a media wire onto a new workflow creates a real, editable
// placeholder immediately. Its Comfy node ID is the stable Automation port key.
export function inputCanvas(type) {
    const [label]=placeholders[type];
    const ui=blankCanvas();
    ui.last_node_id=1;
    const types=label==="Image"?["IMAGE","MASK"]:[label.toUpperCase()];
    ui.nodes.push({id:1,type,pos:[60,80],size:[250,100],flags:{},order:0,mode:0,properties:{},
        inputs:[],outputs:types.map(type=>({name:type,type,links:null})),widgets_values:[label]});
    return {ui,graph:{"1":{class_type:type,inputs:{name:label}}}};
}
export const isDraft=n=>n.kind==="workflow" &&
    Object.values(n.data.graph).every(node=>Object.hasOwn(placeholders,node.class_type));
