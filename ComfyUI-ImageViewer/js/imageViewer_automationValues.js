// ComfyUI primitive values can be serialized in checkpoints. In-memory model
// objects and tensors belong to the workflow that produced them.
export const scalarTypes = {int:"INT",float:"FLOAT",boolean:"BOOLEAN",text:"STRING",combo:"COMBO"};
export const valueGroups = {
    "Values":["int","float","string","boolean","combo"],
    "Math & comparison":["math","round","compare","logic","not"],
    "Strings":["join","replace","stringLength","case"],
};

export const operations = {
    math: {add:"Add",subtract:"Subtract",multiply:"Multiply",divide:"Divide",modulo:"Modulo",min:"Minimum",max:"Maximum",power:"Power"},
    round: {nearest:"Nearest",floor:"Floor",ceil:"Ceiling",trunc:"Truncate"},
    compare: {equal:"=",different:"≠",less:"<",greater:">",atMost:"≤",atLeast:"≥"},
    logic: {and:"AND",or:"OR",xor:"XOR"},
    case: {upper:"Uppercase",lower:"Lowercase",trim:"Trim"},
};
export const defaultOp = kind => Object.keys(operations[kind])[0];

export function valueSpecs(input,out) {
    const pair = (type,value) => [input("a","A",type,value),input("b","B",type,value)];
    const one = (name,type,value) => [name,[input("value","Value",type,value)],[out("result",scalarTypes[type],type)]];
    const str = label => input(label.toLowerCase(),label,"text");
    const result = type => [out("result",scalarTypes[type],type)];
    return {
        int:one("Int","int",0), float:one("Float","float",0), boolean:one("Boolean","boolean",false),
        string:one("String","text",""),
        combo:["Combo",[input("lines","Choices · one per line","text"),input("index","Choice number","int",1)],result("combo")],
        math:["Math",pair("float",0),result("float")],
        round:["Round to Int",[input("value","Value","float",0)],result("int")],
        compare:["Compare",pair("float",0),result("boolean")],
        logic:["Boolean Logic",pair("boolean",false),result("boolean")],
        not:["Not",[input("value","Value","boolean",false)],result("boolean")],
        join:["Join Strings",[...pair("text",""),str("Separator")],result("text")],
        replace:["Replace String",[str("String"),str("Find"),str("Replacement")],result("text")],
        stringLength:["String Length",[str("String")],result("int")],
        case:["String Case",[str("String")],result("text")],
    };
}

export const valueKinds = new Set(Object.values(valueGroups).flat());
export function evaluateValue(n,v) {
    const {a,b,value} = v;
    const op = n.data.operator ?? (operations[n.kind] && defaultOp(n.kind));
    if (operations[n.kind] && !Object.hasOwn(operations[n.kind],op)) throw Error("Unknown operation");
    switch (n.kind) {
        case "int": case "float": case "boolean": case "string": return value;
        case "combo": {
            const choices = v.lines.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
            if (v.index < 1 || v.index > choices.length) throw Error("Choose an existing entry, starting at 1");
            return choices[v.index-1];
        }
        case "math": {
            const x = {add:a+b,subtract:a-b,multiply:a*b,divide:a/b,modulo:a%b,min:Math.min(a,b),max:Math.max(a,b),power:a**b}[op];
            if (!Number.isFinite(x)) throw Error("Math result is not finite");
            return x;
        }
        case "round": {
            const x = op === "nearest" ? Math.round(value) : Math[op](value);
            if (!Number.isSafeInteger(x)) throw Error("Integer outside safe range");
            return x;
        }
        case "compare": return {equal:a===b,different:a!==b,less:a<b,greater:a>b,atMost:a<=b,atLeast:a>=b}[op];
        case "logic": return {and:a&&b,or:a||b,xor:a!==b}[op];
        case "not": return !value;
        case "join": return a+v.separator+b;
        case "replace":
            if (!v.find) throw Error("Enter text to find");
            return v.string.replaceAll(v.find,()=>v.replacement);
        case "stringLength": return Array.from(v.string).length;
        case "case": return op === "upper" ? v.string.toUpperCase() : op === "lower" ? v.string.toLowerCase() : v.string.trim();
    }
}

// Read the same definitions ComfyUI supplies through object_info. Older canvas
// files may also carry explicit socket types when the extension isn't installed.
export function workflowTypes(graph,ui,registry) {
    const types = {};
    const nodes = new Map((ui?.nodes || []).map(n => [String(n.id),n]));
    for (const [id,node] of Object.entries(graph)) {
        const defs = registry?.[node.class_type]?.nodeData?.input;
        for (const name of Object.keys(node.inputs || {})) {
            const spec = defs?.required?.[name] ?? defs?.optional?.[name];
            const socket = nodes.get(id)?.inputs?.find(p => p.name === name);
            const kind = Array.isArray(spec?.[0]) ? "COMBO" : spec?.[0] ?? socket?.type;
            const type = Object.keys(scalarTypes).find(k => scalarTypes[k] === kind);
            if (type) types[JSON.stringify([id,name])] = type;
        }
    }
    return types;
}

// Query the installed menu at edit time. Avoid copying model inventories into
// every saved graph, and preserve the original choice on a different machine.
export function comboChoices(node, port, registry) {
    if (node.kind !== "workflow" || port.type !== "combo") return [];
    const [,id,,name] = port.path;
    const defs = registry?.[node.data.graph[id].class_type]?.nodeData?.input;
    const spec = defs?.required?.[name] ?? defs?.optional?.[name];
    const options = Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
    return Array.isArray(options) ? options.filter(x => typeof x === "string") : [];
}
