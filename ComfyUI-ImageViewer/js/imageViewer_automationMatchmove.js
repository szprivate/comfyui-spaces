// The local tracker owns camera animation. The MCP client can only place each
// solve as a whole in one world, with a uniform conversion from solve units.
import { cameraToItem, mat3, eulerXYZ, unwrapEuler, fovV, projectPoint, pointToScene,
    backplatePlace, solveVerdict } from "./imageViewer_matchmoveData.js";
import { makeCameraItem, makeGroupItem, makeImagePlaneItem, lookRotation } from "./imageViewer_scene3d.js";

const round = v => v.map(x => +x.toFixed(5));

export function relativeSolve(p, solve) {
    const {width,height,frames} = p;
    const {focal_px,rms,mode} = solve;
    if (!(focal_px > 0) || !Number.isFinite(rms)) throw Error("Invalid camera solve");
    const keys = [];
    let origin, inverse, prev;
    const local = pos => mat3.vec(inverse,pos.map((x,i) => x-origin[i]));
    for (let i=0; i<frames; ++i) {
        const pose = solve.frames?.[i];
        if (!pose) throw Error("Missing solve at frame "+i+". Check tracking coverage in Matchmove.");
        const {matrix,position} = cameraToItem(pose.R,pose.t);
        if (!i) { origin = position; inverse = mat3.tr(matrix); }
        const rot = i ? unwrapEuler(eulerXYZ(mat3.mul(inverse,matrix)),prev) : [0,0,0];
        keys.push({position:local(position),rotation:rot});
        prev = rot;
    }
    // One well-tracked landmark per image cell. Supply both depth and
    // normalised screen location so the agent can identify common surfaces.
    const cells = new Map();
    if (mode === "free") for (const q of [...(solve.points || [])].sort((a,b) => a.error-b.error)) {
        const pixel = projectPoint(solve,0,q.X,null,width,height);
        if (!pixel) continue;
        const u = pixel[0]/width, v = pixel[1]/height;
        if (u<0 || u>=1 || v<0 || v>=1) continue;
        const cell = Math.floor(u*5)+5*Math.floor(v*4);
        if (!cells.has(cell)) cells.set(cell,{uv:round([u,v]),xyz:round(local(pointToScene(q.X)))});
    }
    return {fov:fovV(focal_px,height),rms,mode,keys,landmarks:[...cells.values()]};
}

export function sameSequence(plate, file) {
    if (plate.path === file) return true;
    if (plate.kind !== "sequence" || file.length !== plate.path.length) return false;
    const m = /#+(?=\.[^.]+$)/.exec(plate.path);
    return m && file.slice(0,m.index) === plate.path.slice(0,m.index) &&
        /^\d+$/.test(file.slice(m.index,m.index+m[0].length)) &&
        file.slice(m.index+m[0].length) === plate.path.slice(m.index+m[0].length);
}

// Keep only local poses and job IDs in the graph. Previews are sampled from
// the same decoder as tracking, including EXRs, sequences and rotated films.
export async function trackSet(files, options, job, save, stop, {request,preview,wait}) {
    const single = options.images === "single" ? "1" : "0";
    const solves = job.solves ??= [];
    const run=(stage,body)=>nativeJob(stage,body,job,save,stop,{request,wait});
    for (const file of files) {
        if (stop()) return;
        if (solves.some(p => sameSequence(p,file))) continue;
        if (solves.length >= 16) throw Error("Use up to 16 distinct plates per matchmove set.");
        const p = await request("/imageviewer/mm_plate?"+new URLSearchParams({path:file,single}));
        if (solves.some(s => s.path === p.path)) continue;
        const {path,name,width,height,frames,fps,kind} = p;
        if (!(width && height && frames)) throw Error("Cannot read "+name);
        const first = solves.find(s => s.frames>1);
        if (frames>1 && first && Math.abs(first.fps-fps)>0.001)
            throw Error(name+" has a different frame rate. Conform moving plates to one rate before tracking.");
        const plate = {path,name,width,height,frames,fps,kind};
        const focal = p.camera?.fov_h > 0 ? width/2/Math.tan(p.camera.fov_h*Math.PI/360) : null;
        if (frames === 1) {
            Object.assign(plate,{mode:"static",fov:focal ? fovV(focal,height) : null});
        } else {
            try {
                let tracks;
                if (job.active?.stage !== "solve") {
                    job.progress = "Tracking "+name;
                    const tracked = await run("track",{path,mode:"auto",from:0,to:frames-1});
                    if (stop()) return;
                    tracks = tracked.tracks;
                    if (!tracks?.length) throw Error("No usable tracks");
                    delete job.active;
                }
                job.progress = "Solving "+name;
                const solved = await run("solve",{width,height,tracks,focal_px:focal,
                    mode:options.motion || "auto",range:[0,frames-1]});
                if (stop()) return;
                Object.assign(plate,relativeSolve(p,solved.result));
                delete job.active;
            } catch (e) {
                throw Error(name+" · "+e.message);
            }
        }
        solves.push(plate);
        job.progress = solves.length+" cameras ready";
        await save();
    }
    return cameraPreviews(solves,stop,preview,single);
}

export async function nativeJob(stage,body,job,save,stop,{request,wait}) {
        if (!job.active) {
            const {job:id} = await request("/imageviewer/mm_"+stage,body);
            job.active = {stage,id};
            await save();
        }
        while (!stop()) {
            const r = await request("/imageviewer/mm_job?job="+encodeURIComponent(job.active.id));
            if (r.state === "done") return r;
            if (r.state !== "running") throw Error(r.error || "Matchmove "+r.state);
            await wait(600);
        }
    }

export async function cameraPreviews(solves,stop,preview,single="1") {
    if (!solves.length || solves.length>16) throw Error("Use 1–16 cameras per layout");
    const rate=solves.find(p=>p.frames>1)?.fps;
    if (solves.some(p=>p.frames>1 && Math.abs(rate-p.fps)>0.001)) throw Error("Conform moving plates to one frame rate");
    const plates = [];
    for (const {path,name,width,height,frames,fps,mode,fov,rms,keys,landmarks} of solves) {
        const images = [];
        for (const frame of new Set([0,frames-1])) {
            if (stop()) return;
            images.push(await preview("/imageviewer/mm_frame?"+new URLSearchParams({path,single,frame,size:768})));
        }
        const last = keys?.at(-1);
        plates.push({name,width,height,frames,fps,mode,fov,rms,landmarks,images,
            end:last && {position:round(last.position),rotation:round(last.rotation)}});
    }
    return plates;
}

export function addCameras(scene, solves, placements) {
    if (!solves.length || placements.length!==solves.length) throw Error("Supply one placement per camera");
    scene.fps = solves.find(s => s.frames>1)?.fps || scene.fps;
    scene.length = Math.max(...solves.map(s => s.frames));
    scene.lengthSet = true;
    const notes = ["Check shared landmarks in each camera. RMS measures tracking within a plate only."];
    for (const [i,p] of solves.entries()) {
        const placement=placements.find(c=>c.plate===i+1);
        if (!placement || !(placement.scale>0)) throw Error("Invalid placement for plate "+(i+1));
        const {position,target,roll,scale,fov,note}=placement;
        const label = (i+1)+" · "+p.name;
        const group = makeGroupItem("Placement "+label);
        group.position = position;
        group.rotation = placement.rotation?.slice() || lookRotation(position,target);
        group.rotation[2] += roll || 0;
        const cam = makeCameraItem("Camera "+label,{parent:group.id,position:[0,0,0],
            resolution:[p.width,p.height],fov:p.fov ?? fov ?? 45});
        if (!i) scene.activeCamera = cam.id;
        scene.items.push(group,cam);
        if (p.keys) {
            cam.tracks.position = p.keys.map((k,f) => ({f,v:k.position.map(x => x*scale),ease:"linear"}));
            cam.tracks.rotation = p.keys.map((k,f) => ({f,v:k.rotation,ease:"linear"}));
            const plane = makeImagePlaneItem({path:p.path,name:p.name,kind:"plate"},"Plate "+label);
            delete plane.offset;
            Object.assign(plane,backplatePlace(cam.fov,50),{parent:cam.id,visible:false});
            scene.items.push(plane);
            notes.push(label+" · "+p.mode+" · "+p.frames+" frames · "+p.rms.toFixed(2)+" px RMS · "+solveVerdict(p.rms));
        } else {
            cam.reference = {src:{path:p.path},opacity:0,wipe:1};
            notes.push(label+" · static · estimated pose");
        }
        if (note) notes.push(note);
    }
    return notes.join("\n");
}
