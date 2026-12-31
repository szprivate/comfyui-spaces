// Display-only OCIO conversion. The native video remains the decoder, audio
// source and transport. A canvas mirrors its geometry, including compare wipes.
import { api } from "../../scripts/api.js";

const size = 65;
let cached;
function cube(cs, ev) {
    const key = new URLSearchParams({cs, ev}).toString();
    if (cached?.key === key) return cached.promise;
    const promise = api.fetchApi("/imageviewer/video_lut?" + key, {cache:"no-store"}).then(async response => {
        if (!response.ok) throw Error("Video LUT HTTP " + response.status);
        const data = new Uint8Array(await response.arrayBuffer());
        if (data.length !== 3 * size ** 3) throw Error("Invalid video LUT");
        return data;
    });
    cached = {key, promise};
    promise.catch(() => { if (cached?.promise === promise) cached = null; });
    return promise;
}

function gpu(gl, table) {
    const program = gl.createProgram();
    function shader(type, source) {
        const s = gl.createShader(type);
        gl.shaderSource(s, "#version 300 es\n" + source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(program,s);
        gl.deleteShader(s);
    }
    shader(gl.VERTEX_SHADER, `
        out vec2 uv;
        void main() {
            vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
            gl_Position = vec4(p*2.-1.,0.,1.);
            uv = vec2(p.x,1.-p.y);
        }`);
    shader(gl.FRAGMENT_SHADER, `
        precision highp float;
        in vec2 uv;
        uniform sampler2D frame;
        uniform highp sampler3D lut;
        out vec4 result;
        void main() {
            vec4 c = texture(frame,uv);
            vec3 coord = (sqrt(c.rgb)*64.+0.5)/65.;
            result = vec4(texture(lut,coord).rgb,c.a);
        }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    function texture(unit, type, name) {
        gl.activeTexture(gl.TEXTURE0+unit);
        gl.bindTexture(type,gl.createTexture());
        gl.texParameteri(type,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(type,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.uniform1i(gl.getUniformLocation(program,name),unit);
    }
    texture(1,gl.TEXTURE_3D,"lut");
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.RGB8,size,size,size,0,gl.RGB,gl.UNSIGNED_BYTE,table);
    texture(0,gl.TEXTURE_2D,"frame");
    return v => {
        gl.viewport(0,0,v.videoWidth,v.videoHeight);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,v);
        gl.drawArrays(gl.TRIANGLES,0,3);
    };
}

// Software fallback for systems where Electron disables WebGL.
function software(canvas, table) {
    const ctx = canvas.getContext("2d", {willReadFrequently:true});
    const index = Array.from({length:256}, (_,i) => Math.round(Math.sqrt(i/255)*(size-1)));
    return v => {
        ctx.drawImage(v,0,0);
        const pixels = ctx.getImageData(0,0,canvas.width,canvas.height);
        const a = pixels.data;
        for (let i=0; i<a.length; i+=4) {
            const j = 3*(index[a[i]] + size*(index[a[i+1]] + size*index[a[i+2]]));
            a[i] = table[j]; a[i+1] = table[j+1]; a[i+2] = table[j+2];
        }
        ctx.putImageData(pixels,0,0);
    };
}

export function videoColor(owner, video, frame) {
    if (!video) return;
    const cs = frame && owner.colorOf(frame);
    const ev = Number(owner.exposure) || 0;
    const enabled = cs && cs !== owner._colorInfo.target && !owner._editPlayOn;
    const old = video._displayColor;
    if (enabled && old?.cs === cs && old.ev === ev) return;
    old?.dispose();
    if (!enabled) return;
    const canvas = video.ownerDocument.createElement("canvas");
    canvas.className = "img-layer video-color";
    let gl, draw, callback;
    const mirror = () => {
        canvas.style.cssText = video.style.cssText;
        canvas.style.zIndex = video === owner.videoCompare ? "2" : "1";
    };
    const observer = new MutationObserver(mirror);
    const job = video._displayColor = {cs,ev,dispose() {
        observer.disconnect();
        video.removeEventListener("loadeddata",render);
        video.removeEventListener("seeked",render);
        if (callback != null) {
            if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(callback);
            else cancelAnimationFrame(callback);
        }
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
        canvas.remove();
        delete video._displayColor;
        video._imageViewerEv = 0;
        owner.applyExposure();
    }};
    function fail(error) {
        if (video._displayColor !== job) return;
        job.dispose();
        console.warn("Spaces video colour",error);
        import("./imageViewer_exportUI.js").then(m => m.notice("warn","Video colour unavailable",String(error)));
    }
    function render() {
        if (video.readyState < 2 || !video.videoWidth || video._displayColor !== job) return;
        try {
            if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
            if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
            draw(video);
        } catch (error) { fail(error); }
    }
    function tick() {
        render();
        if (video._displayColor !== job) return;
        callback = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    }
    cube(cs,ev).then(table => {
        if (video._displayColor !== job) return;
        gl = canvas.getContext("webgl2",{alpha:false, antialias:false});
        draw = gl ? gpu(gl,table) : software(canvas,table);
        video._imageViewerEv = ev;
        owner.applyExposure();
        video.after(canvas);
        mirror();
        observer.observe(video,{attributes:true,attributeFilter:["style"]});
        video.addEventListener("loadeddata",render);
        video.addEventListener("seeked",render);
        tick();
    }).catch(fail);
}
