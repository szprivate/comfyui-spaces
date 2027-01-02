// One declarative catalogue for the picker, planning, Inspector and the
// Agent/MCP discovery tools. Execution is always dispatched by a trusted id.
export const itemTypes = {
    media:"Media", text:"Text", int:"Int", float:"Float", boolean:"Boolean", combo:"Combo",
    motion:"Motion", clip:"Clip", camera:"Camera", tracks:"Tracks", pointCloud:"Point cloud", scene:"3D scene",
    object:"Object", transform:"Transform", comp:"Comp", cut:"Timeline", grade:"Grade", mask:"Mask",
    brief:"Brief", report:"Report", json:"JSON", layout:"Scene layout", placements:"Camera placements",
};
export const allTypes = {...itemTypes,...Object.fromEntries(Object.entries(itemTypes).map(([k,v])=>["list:"+k,"List · "+v]))};
const records = {};
const input = (id,name,type,value,choices) => ({id,name,type,show:true,value:value ?? "",required:value===undefined,...(choices && {choices})});
const file = input("file","Media","media"), scene = input("scene","Scene","scene");
const brief = input("brief","Brief","text"), fps = input("fps","FPS","float",24);
const text = (id,name,value="")=>input(id,name,"text",value);
const num = (id,name,value=0)=>input(id,name,"float",value);
const int = (id,name,value=1)=>input(id,name,"int",value);
const pick = (id,name,...choices)=>input(id,name,"combo",choices[0],choices);
const result = (type,name=itemTypes[type])=>[["result",name,type]];
const media = result("media"), document = ["document","Comp","comp"], report = ["report","Report","report"];
const cut = input("timeline","Timeline","cut"), clip = input("clip","Clip","clip");
const camera = input("camera","Camera","camera"), tracks = input("tracks","Tracks","tracks");
const reference = input("reference","Reference","media");
const frames = int("frames","Frames"), size = [int("width","Width",1920),int("height","Height",1080)];
const item = input("item","Item","media"), list = input("items","Items","list:media");
const position = [num("x","X"),num("y","Y"),num("z","Z")];
function register(category,execution) {
    return (id,name,inputs,outputs,options={})=>{
        records[id]={id,name,category,execution,inputs,outputs:outputs.map(([id,name,type])=>({id,name,type})),...options};
    };
}
const data = register("Data","local");
data("collect","Collect",[item],result("list:media","Items"),{batch:true,typed:true});
data("spread","Unpack list",[list],result("media","Item"),{typed:true,spread:true});
data("listItem","List item",[list,int("index","Item number")],result("media","Item"),{typed:true});
data("filterList","Filter list",[list,text("contains","Contains")],result("list:media","Filtered"),{typed:true});
data("sortList","Sort list",[list,text("key","Field"),pick("direction","Order","ascending","descending")],result("list:media","Sorted"),{typed:true});
data("parseJSON","Parse JSON",[text("source","JSON","{}")],result("json"));
data("dictionary","Dictionary",[text("key","Field","name"),text("value","Value")],result("json"));
data("table","Table from TSV",[text("source","Header and rows")],result("list:json","Rows"));
data("getField","Read field",[input("data","Data","json"),text("key","Field","name")],result("text"));
data("formatData","Format as JSON",[item],result("text"),{typed:true});
data("asType","Read typed data",[input("data","JSON","json")],result("media","Value"),{typed:true});
data("makeBrief","Creative brief",[text("description","Description"),text("criteria","Acceptance criteria")],result("brief"));
data("readReport","Read report",[input("data","Report","report")],[["result","Summary","text"],["pass","Pass","boolean"]]);
data("readBrief","Read brief",[input("data","Brief","brief")],[["result","Description","text"],["criteria","Criteria","text"]]);
data("makeGrade","Grade settings",[num("gain","Gain",1),num("offset","Offset"),num("gamma","Gamma",1)],result("grade"));
data("transform","Transform",[...position,num("rx","Pitch"),num("ry","Yaw"),num("rz","Roll"),num("scale","Scale",1)],result("transform"));
const logic = register("Pipeline","local");
logic("checkpoint","Checkpoint",[item],result("media","Saved value"),{typed:true});
logic("cache","Cache",[item],result("media","Cached value"),{typed:true});
logic("retry","Retry",[item,input("pass","Pass","boolean"),int("max","Maximum retries",1)],result("media","Accepted"),{typed:true});
logic("notify","Notify",[item,text("message","Message","Ready for review")],result("media","Value"),{typed:true});
logic("gate","Review gate",[item,input("pass","Pass","boolean",true),text("note","Review notes")],result("media","Approved"),{typed:true});
logic("switchValue","Switch",[input("condition","Condition","boolean",true),input("yes","True","media"),input("no","False","media")],result("media","Value"),{typed:true});
logic("whileLoop","While",[num("start","Start"),num("limit","While below",10),num("step","Step",1),int("max","Maximum iterations",100)],result("float"));
const source = register("Media tools","viewer");
source("metadata","Metadata",[file],[["result","Metadata","json"],["width","Width","int"],["height","Height","int"],["frames","Frames","int"],["fps","FPS","float"]]);
source("extract","Extract frame",[file,int("frame","Frame · zero based",0)],media);
source("sample","Extract frames",[file,int("count","Samples",4)],result("list:media","Frames"));
source("proxy","Still proxy",[file,int("size","Longest edge",960)],media);
source("sheet","Contact sheet",[file,int("columns","Columns",4),int("size","Cell size",320)],media,{batch:true});
source("saveCopy","Export copy",[file],media);
source("plateSet","Group plates",[file,pick("images","Numbered images","sequence","single")],result("list:media","Plates"),{batch:true});
const mm = register("Matchmove","viewer");
mm("trackFeatures","Track features",[file,int("count","Features",200),text("region","Optional object region · x,y,w,h")],result("tracks"));
mm("solveCamera","Solve camera",[tracks,pick("motion","Camera motion","auto","free","tripod"),num("focal","Focal px · 0 for auto")],
    [...result("camera"),["points","Landmarks","pointCloud"],["error","RMS (px)","float"]]);
mm("solveObject","Solve object",[camera,tracks],result("object","Object motion"));
mm("evaluateSolve","Evaluate solve",[camera,num("limit","Maximum RMS (px)",1)],[...result("camera"),["pass","Pass","boolean"],report]);
mm("placeCamera","Place camera",[camera,input("pose","Transform","transform"),int("plate","Plate number")],result("placements"));
mm("combinePlacements","Collect placements",[input("item","Placement","placements")],result("placements"),{batch:true});
mm("alignCameras","Align cameras",[input("cameras","Cameras","list:camera"),input("placements","Placements","placements"),scene],[...result("scene"),report]);
const three = register("3D","viewer");
three("insertObject","Insert object",[scene,input("item","Object","object")],result("scene"));
three("newScene","Create scene",[input("layout","Layout · optional","layout",""),fps,frames],result("scene"));
three("loadScene","Load scene",[input("path","Scene path","text")],result("scene"));
three("addObject","Add object",[scene,pick("shape","Shape","box","sphere","plane","cylinder","cone","torus"),text("label","Name","Object"),text("color","Colour","#8496ac"),...position],[...result("scene"),["item","Object","object"]]);
three("setTransform","Set transform",[scene,text("label","Object name"),input("pose","Transform","transform")],result("scene"));
three("setMotion","Apply object motion",[scene,text("label","Object name"),input("motion","Motion","object")],result("scene"));
three("addCamera","Add camera",[scene,text("label","Name","Shot camera"),...position,num("fov","Vertical FOV",45),...size],result("scene"));
three("addLight","Add light",[scene,pick("light","Light","point","directional","spot","area"),num("power","Intensity",100),text("color","Colour","#ffffff"),...position],result("scene"));
three("renderScene","Render preview",[scene,text("label","Camera · empty for active"),...size,frames,fps],[...media,document]);
const comp = register("Comp","viewer");
comp("loadComp","Load Comp",[input("path","Comp path","text")],result("comp"));
comp("applyComp","Apply Comp",[input("source","Comp","comp"),file,text("label","Read node · empty for first")],result("comp"));
comp("renderComp","Render Comp",[input("source","Comp","comp")],media);
comp("colorMatch","Match colour",[file,reference,num("amount","Amount",1),...size,frames,fps],[...media,document]);
comp("applyGrade","Apply grade",[file,input("settings","Grade","grade"),...size,frames,fps],[...media,document]);
comp("composite","Composite",[file,input("foreground","Foreground","media"),input("mask","Mask · optional","mask",""),...size,frames,fps],[...media,document]);
comp("difference","Measure difference",[file,reference],[["result","Mean RGB error","float"],report]);
const paint = register("Paint","viewer");
paint("mask","Create mask",[file,pick("channel","Source","luma","alpha","red","green","blue"),num("threshold","Threshold",0.5),input("invert","Invert","boolean",false)],result("mask"));
paint("applyLayer","Apply layer",[file,input("foreground","Layer","media"),input("mask","Mask","mask"),num("opacity","Opacity",1)],media);
paint("inpaint","Inpaint · Heal",[file,input("mask","Mask","mask"),int("iterations","Smoothing passes",3)],media);
paint("outpaint","Extend canvas",[file,int("padding","Padding",128)],[...media,["mask","Outpaint mask","mask"]]);
const edit = register("Edit","viewer");
export const clipPort=i=>input(i===1?"clip":"clip"+i,"Clip "+i,"clip","");
edit("createClip","Create clip",[file,text("label","Clip ID"),num("start","In (seconds)"),num("length","Length (seconds)",3)],result("clip"));
edit("trim","Trim clip",[clip,num("start","In (seconds)"),num("length","Length (seconds)",3)],result("clip"));
edit("clipFile","Clip media",[clip],media);
edit("timeline","Create timeline",[clipPort(1),clipPort(2),fps],result("cut"),{batch:true,dynamicPorts:true});
edit("append","Add clips",[cut,clipPort(1),clipPort(2)],result("cut"),{batch:true,dynamicPorts:true});
edit("arrange","Arrange timeline",[cut,text("order","Clip numbers","1,2")],result("cut"));
edit("renderTimeline","Render timeline",[cut],media);
edit("exportTimeline","Export OTIO",[cut],result("cut"));
const agent = register("Agent tools","agent");
agent("draftScene","Design environment",[input("file","Concept image","media"),brief],result("layout"),{task:"buildScene"});
agent("reconstruct","Reconstruct environment",[input("cameras","Cameras","list:camera"),brief],[...result("layout"),["placements","Placements","placements"]],{task:"matchmove"});
agent("structured","Agent task · typed",[brief],result("text","Reply"),{task:"structured"});
export const registry = Object.freeze(records);
export const specFor = n => Object.hasOwn(registry,n.kind) ? registry[n.kind] : null;
export const userPorts = types => Object.fromEntries(types.map(k=>[k,allTypes[k]]));
export const agentInputs = {...allTypes};
export const agentOutputs = userPorts(["text","float","int","boolean","json","brief","report","grade","transform","object","layout","placements",
    "list:text","list:float","list:int","list:json","list:transform","list:object"]);
export const permissions = {inspect:"Inspect attached media",layout:"Create 3D layout",object:"Propose geometry",transform:"Propose transforms"};
export const presets = {
    analyse:["Analyse","Analyse the supplied material. Explain the visible evidence and uncertainties.","report"],
    environment:["Environment Artist","Build an editable environment matching the reference, scale and light.","layout"],
    matchmove:["Matchmove Supervisor","Check the solves against the supplied landmarks. Report drift, scale and alignment concerns.","report"],
    storyboard:["Storyboard Artist","Break the screenplay into at least two ordered, self-contained storyboard panel prompts. Repeat the consistent art direction, setting and character descriptions in each prompt. Include framing, action, screen direction and continuity.","list:text"],
    continuity:["Continuity Supervisor","Check adjacent shots for geography, action and eyeline continuity.","report"],
    cinematographer:["Cinematographer","Plan camera placement, lenses and lighting for this brief.","json"],
    colourist:["Colourist","Propose a neutral grade matching the reference.","grade"],
    technical:["Technical QA","Evaluate the supplied criteria. Report any technical issues.","report"],
};
export function presetData(key="analyse") {
    const [role,instructions,type] = presets[key];
    return {role,instructions,permissions:["inspect",...(type==="layout"?["layout"]:[])],
        inputs:[{id:"source",name:"Source",type:key==="storyboard"?"text":"media"}],
        outputs:[{id:"result",name:"Result",type}],batch:["matchmove","continuity"].includes(key)};
}
export function contract(data) {
    const {inputs,outputs} = data;
    if (!Array.isArray(inputs) || !Array.isArray(outputs) || !outputs.length || inputs.length+outputs.length>32)
        throw Error("Provide up to 32 ports including at least one output");
    const names = new Set(["brief"]);
    for (const [rows,types] of [[inputs,agentInputs],[outputs,agentOutputs]]) for (const p of rows) {
        if (!/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(p.id) || Object.hasOwn(Object.prototype,p.id) || names.has(p.id)
            || !Object.hasOwn(types,p.type) || !p.name?.trim()) throw Error("Invalid or duplicate agent port");
        names.add(p.id);
    }
    return {inputs:[input("brief","Instructions","text",data.instructions),...inputs.map(p=>input(p.id,p.name,p.type))],
        outputs:outputs.map(({id,name,type})=>({id,name,type}))};
}
