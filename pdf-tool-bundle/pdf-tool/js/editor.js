// Page editor: place pictures and text on one page. Item positions are fractions (0-1)
// of the page as displayed (after rotation), measured from the top-left corner.
const $ = id => document.getElementById(id);
let cur, sel, scale, vis, onDone, clipboardImage = null, annotationMode = null, annotationColor = '#ffdf45';

export function setClipboardImage(image) { clipboardImage = image; }
export function hasClipboardImage() { return !!clipboardImage; }

// Paste a snip directly onto a page without opening the page editor.
export async function pasteClipboardToPage(p) {
  if (!clipboardImage) return;
  const { bytes, mime, url } = clipboardImage;
  const im = new Image(); im.src = url;
  await im.decode();
  const pg = await p.file.doc.getPage(p.idx + 1);
  const rotation = (pg.rotate + p.rot) % 360;
  const vis = pg.getViewport({ scale: 1, rotation });
  const ar = im.naturalHeight / im.naturalWidth;
  let w = 0.3, h = w * ar * vis.width / vis.height;
  if (h > 0.6) { h = 0.6; w = h * vis.height / (ar * vis.width); }
  const it = { type: 'image', bytes: new Uint8Array(bytes), mime, url, originalBytes: new Uint8Array(bytes), originalMime: mime, appearance: 'original', ar, x: (1 - w) / 2, y: (1 - h) / 2, w, h, opacity: 1 };
  p.items ||= [];
  p.items.push(it);
}

export async function openEditor(p, done) {
  cur = p; p.items ||= []; sel = null; onDone = done; annotationMode = null; healingActive=false; healingTouched=false; if(healingCanvas){healingCanvas.remove();healingCanvas=null;healingCtx=null;} updateAnnotationButtons();
  const pg = await p.file.doc.getPage(p.idx + 1), rot = (pg.rotate + p.rot) % 360;
  vis = pg.getViewport({ scale: 1, rotation: rot });
  const w = Math.max(200, Math.min(760, innerWidth - 32, (innerHeight - 130) * vis.width / vis.height));
  scale = w / vis.width;
  const dpr = devicePixelRatio || 1, v = pg.getViewport({ scale: scale * dpr, rotation: rot });
  const c = $('ecanvas'), h = v.height / dpr;
  c.width = v.width; c.height = v.height;
  for (const e of [c, $('stage')]) { e.style.width = w + 'px'; e.style.height = h + 'px'; }
  $('emsg').textContent = '';
  $('editor').hidden = false;
  $('layer').replaceChildren();
  p.items.forEach(mount);
  select(null);
  await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
  setupHealingCanvas(); bindHealingCanvas();
}

function close() {
  const sw = $('stage').clientWidth, sh = $('stage').clientHeight;
  for (const it of cur.items) {
    if (it.type === 'text' && it.el) { it.w = it.el.offsetWidth / sw; it.h = it.el.offsetHeight / sh; }
    delete it.el;
  }
  cur.items = cur.items.filter(it => it.type !== 'text' || it.text.trim());
  $('editor').hidden = true;
  annotationMode = null; updateAnnotationButtons();
  onDone();
}

function mk(tag, cls, text) { const e = document.createElement(tag); e.className = cls || ''; if (text) e.textContent = text; return e; }

function mount(it) {
  const d = mk('div', 'item'); it.el = d;
  if (it.type === 'image') {
    const im = new Image(); im.src = it.url; im.style.opacity = it.opacity;
    const rs = mk('i', 'rs');
    rs.onpointerdown = e => drag(e, it, 'size');
    d.onpointerdown = e => { if (e.target !== rs) drag(e, it, 'move'); };
    d.append(im, rs);
  } else if (it.type === 'shape') {
    d.classList.add(it.shape === 'highlight' ? 'annotation-highlight' : 'annotation-rectangle');
    d.onpointerdown = e => drag(e, it, 'move');
    styleShape(it);
  } else if (it.type === 'path') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 1000 1000'); svg.setAttribute('preserveAspectRatio','none');
    const line = document.createElementNS('http://www.w3.org/2000/svg','polyline');
    line.setAttribute('points',it.points.map(pt => (pt[0]*1000)+','+(pt[1]*1000)).join(' '));
    line.setAttribute('fill','none'); line.setAttribute('stroke',it.color);
    line.setAttribute('stroke-width','9'); line.setAttribute('stroke-linecap','round'); line.setAttribute('stroke-linejoin','round');
    svg.append(line); d.append(svg); d.onpointerdown = e => drag(e,it,'move');
  } else {
    const t = mk('div', 'txt', it.text); t.contentEditable = 'true';
    t.style.fontWeight = it.bold ? '700' : '400'; t.style.fontStyle = it.italic ? 'italic' : 'normal'; t.style.textDecoration = [it.underline ? 'underline' : '', it.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ') || 'none'; t.style.fontFamily = it.fontFamily === 'Times' ? '"Times New Roman", Times, serif' : it.fontFamily === 'Courier' ? '"Courier New", Courier, monospace' : 'Arial, Helvetica, sans-serif'; t.style.textAlign = it.align || 'left';
    t.oninput = () => { it.text = t.innerText; };
    t.onfocus = () => select(it);
    const m = mk('i', 'mv', '✥'); m.onpointerdown = e => drag(e, it, 'move');
    d.append(t, m);
  }
  $('layer').append(d); place(it);
}

function hexRgba(hex, opacity) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${opacity})`; }
function styleShape(it) {
  if (!it.el) return;
  it.el.style.background = it.shape === 'highlight' ? hexRgba(it.color, it.opacity) : 'transparent';
  it.el.style.border = it.shape === 'rectangle' ? '2px solid ' + it.color : 'none';
}

function place(it) {
  const d = it.el; d.style.left = it.x * 100 + '%'; d.style.top = it.y * 100 + '%';
  if (it.type === 'image' || it.type === 'shape' || it.type === 'path') { d.style.width = it.w * 100 + '%'; d.style.height = it.h * 100 + '%'; }
  else { d.firstChild.style.fontSize = it.size * scale + 'px'; d.firstChild.style.color = it.color; }
}

function select(it) {
  sel = it;
  cur.items.forEach(i => i.el && i.el.classList.toggle('sel', i === it));
  $('eimgctl').hidden = !(it && it.type === 'image');
  $('etxtctl').hidden = !(it && it.type === 'text');
  $('eannctl').hidden = !(it && (it.type === 'shape' || it.type === 'path'));
  $('edel').hidden = !it;
  if (it?.type === 'image') { $('eop').value = it.opacity; $('eoriginal').classList.toggle('active', it.appearance !== 'magic'); $('emagicColor').classList.toggle('active', it.appearance === 'magic'); $('eoriginal').setAttribute('aria-pressed', String(it.appearance !== 'magic')); $('emagicColor').setAttribute('aria-pressed', String(it.appearance === 'magic')); }
  if (it?.type === 'text') { $('esz').value = it.size; $('ecol').value = it.color; $('etxtbold').classList.toggle('active', !!it.bold); $('etxtitalic').classList.toggle('active', !!it.italic); $('etxtbold').setAttribute('aria-pressed', String(!!it.bold)); $('etxtitalic').setAttribute('aria-pressed', String(!!it.italic)); $('etxtunderline').classList.toggle('active', !!it.underline); $('etxtstrike').classList.toggle('active', !!it.strikethrough); $('etxtunderline').setAttribute('aria-pressed', String(!!it.underline)); $('etxtstrike').setAttribute('aria-pressed', String(!!it.strikethrough)); $('etxtalign').value = it.align || 'left'; $('etxtfont').value = it.fontFamily || 'Helvetica'; }
  if (it?.type === 'shape' || it?.type === 'path') $('eanncol').value = it.color;
}

function drag(e, it, mode) {
  e.preventDefault(); e.stopPropagation(); select(it);
  const sw = $('stage').clientWidth, sh = $('stage').clientHeight, x0 = e.clientX, y0 = e.clientY, o = { x: it.x, y: it.y, w: it.w };
  const move = ev => {
    const dx = (ev.clientX - x0) / sw, dy = (ev.clientY - y0) / sh;
    if (mode === 'move') { it.x = Math.min(Math.max(o.x + dx, 0), 1 - it.w); it.y = Math.min(Math.max(o.y + dy, 0), 1 - it.h); }
    else { it.w = Math.min(Math.max(o.w + dx, 0.03), 1 - it.x); it.h = it.w * it.ar * vis.width / vis.height; }
    place(it);
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

async function addImage(file) {
  if (!/^image\/(png|jpeg)$/.test(file.type)) { $('emsg').textContent = 'Only PNG and JPG pictures are supported.'; return; }
  const bytes = new Uint8Array(await file.arrayBuffer()), url = URL.createObjectURL(new Blob([bytes], { type: file.type }));
  const im = new Image(); im.src = url;
  try { await im.decode(); } catch { $('emsg').textContent = 'Couldn’t read that picture.'; return; }
  const ar = im.naturalHeight / im.naturalWidth, w = 0.3;
  const it = { type: 'image', bytes, mime: file.type, url, originalBytes: new Uint8Array(bytes), originalMime: file.type, appearance: 'original', ar, x: 0.1, y: 0.1, w, h: w * ar * vis.width / vis.height, opacity: 1 };
  cur.items.push(it); mount(it); select(it);
}



async function applyImageAppearance(mode) {
  const it = sel;
  if (!it || it.type !== 'image' || it.appearance === mode) return;
  try {
    if (!it.originalBytes) { it.originalBytes = new Uint8Array(it.bytes); it.originalMime = it.mime; }
    if (mode === 'original') {
      it.bytes = new Uint8Array(it.originalBytes);
      it.mime = it.originalMime || 'image/png';
      it.url = URL.createObjectURL(new Blob([it.bytes], { type: it.mime }));
    } else {
      if (!it.magicBytes) {
        const source = new Blob([it.originalBytes], { type: it.originalMime || it.mime });
        const image = new Image(), sourceUrl = URL.createObjectURL(source);
        image.src = sourceUrl;
        try { await image.decode(); } finally { URL.revokeObjectURL(sourceUrl); }
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height), data = pixels.data;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const contrast = (v) => Math.max(0, Math.min(255, (v - 128) * 1.22 + 128));
          const base = contrast(luminance);
          const paperLift = Math.max(0, Math.min(0.24, (luminance - 185) / 290));
          data[i] = Math.min(255, base + (contrast(r) - base) * 1.18 + (255 - base) * paperLift);
          data[i + 1] = Math.min(255, base + (contrast(g) - base) * 1.18 + (255 - base) * paperLift);
          data[i + 2] = Math.min(255, base + (contrast(b) - base) * 1.18 + (255 - base) * paperLift);
        }
        ctx.putImageData(pixels, 0, 0);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Could not enhance this image.');
        it.magicBytes = new Uint8Array(await blob.arrayBuffer());
      }
      it.bytes = new Uint8Array(it.magicBytes);
      it.mime = 'image/png';
      it.url = URL.createObjectURL(new Blob([it.bytes], { type: it.mime }));
    }
    it.appearance = mode;
    const preview = it.el?.querySelector('img');
    if (preview) preview.src = it.url;
    select(it);
    $('emsg').textContent = mode === 'magic' ? 'Magic Color applied. Choose Done to keep it in the PDF.' : 'Original appearance restored.';
  } catch (err) {
    $('emsg').textContent = err.message || 'Unable to change the image appearance.';
  }
}


// Healing brush: locally clones nearby pixels into a feathered transparent patch.
// The patch is exported as a page-sized transparent PNG overlay, preserving the
// underlying PDF unless a healing stroke has actually been made.
let healingActive = false, healingCanvas = null, healingCtx = null, healingTouched = false, healingPointer = false;
function setupHealingCanvas() {
  const stage=$('stage');
  if(!healingCanvas){ healingCanvas=document.createElement('canvas'); healingCanvas.id='ehealingcanvas'; healingCanvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:4;display:none;touch-action:none;'; stage.append(healingCanvas); }
  healingCanvas.width=$('ecanvas').width; healingCanvas.height=$('ecanvas').height;
  healingCtx=healingCanvas.getContext('2d');
  healingCanvas.style.display=healingActive?'block':'none';
  healingCanvas.style.pointerEvents=healingActive?'auto':'none';
}
function setHealingMode(on){
  healingActive=!!on; annotationMode=null; updateAnnotationButtons();
  if(healingActive) setupHealingCanvas();
  if(healingCanvas){healingCanvas.style.display=healingActive?'block':'none';healingCanvas.style.pointerEvents=healingActive?'auto':'none';}
  $('eheal').classList.toggle('active',healingActive);$('eheal').setAttribute('aria-pressed',String(healingActive));
  $('ehealctl').hidden=!healingActive;
  $('emsg').textContent=healingActive?'Brush over the unwanted area. Nearby pixels are feathered in.':'';
}
function healDab(clientX,clientY){
  const rect=healingCanvas.getBoundingClientRect(), sx=healingCanvas.width/rect.width, sy=healingCanvas.height/rect.height;
  const x=(clientX-rect.left)*sx,y=(clientY-rect.top)*sy,r=Math.max(6,+$('ehealsize').value/2*sx),d=Math.max(12,Math.round(r*2));
  const src=$('ecanvas'), scratch=document.createElement('canvas');scratch.width=d;scratch.height=d;
  const sc=scratch.getContext('2d');
  // Sample a nearby region offset opposite the stroke, avoiding the painted target.
  const ox=Math.max(0,Math.min(src.width-d,x-d-r*0.85)), oy=Math.max(0,Math.min(src.height-d,y-d));
  sc.drawImage(src,ox,oy,d,d,0,0,d,d);
  const mask=document.createElement('canvas');mask.width=d;mask.height=d;
  const mc=mask.getContext('2d'),g=mc.createRadialGradient(d/2,d/2,d*.22,d/2,d/2,d*.5);
  g.addColorStop(0,'rgba(255,255,255,0.94)');g.addColorStop(.72,'rgba(255,255,255,0.78)');g.addColorStop(1,'rgba(255,255,255,0)');
  mc.fillStyle=g;mc.fillRect(0,0,d,d);sc.globalCompositeOperation='destination-in';sc.drawImage(mask,0,0);
  healingCtx.drawImage(scratch,Math.max(0,Math.min(src.width-d,x-d/2)),Math.max(0,Math.min(src.height-d,y-d/2)));
  healingTouched=true;
}
function bindHealingCanvas(){
  if(!healingCanvas)return;
  healingCanvas.onpointerdown=e=>{if(!healingActive)return;e.preventDefault();healingPointer=true;healingCanvas.setPointerCapture?.(e.pointerId);healDab(e.clientX,e.clientY);};
  healingCanvas.onpointermove=e=>{if(!healingPointer||!healingActive)return;e.preventDefault();healDab(e.clientX,e.clientY);};
  const end=()=>{healingPointer=false;};healingCanvas.onpointerup=end;healingCanvas.onpointercancel=end;
}
function finalizeHealingOverlay(){
  if(!healingTouched||!healingCanvas)return;
  const bytesCanvas=document.createElement('canvas');bytesCanvas.width=healingCanvas.width;bytesCanvas.height=healingCanvas.height;
  bytesCanvas.getContext('2d').drawImage(healingCanvas,0,0);
  const blobUrlCanvas=bytesCanvas;
  const blob=blobUrlCanvas.toDataURL('image/png'), raw=atob(blob.split(',')[1]), bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  const url=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
  cur.items.unshift({type:'image',bytes,mime:'image/png',url,originalBytes:new Uint8Array(bytes),originalMime:'image/png',appearance:'original',ar:vis.height/vis.width,x:0,y:0,w:1,h:1,opacity:1});
  healingTouched=false;
}

function addText() {
  const it = { type: 'text', text: 'Text', size: 18, color: '#000000', fontFamily: 'Helvetica', x: 0.1, y: 0.1, w: 0.2, h: 0.04 };
  cur.items.push(it); mount(it); select(it);
  const t = it.el.firstChild; t.focus(); getSelection().selectAllChildren(t);
}

$('eimg').onclick = () => $('epick').click();
$('eheal').onclick = () => { if(!healingCanvas){setupHealingCanvas();bindHealingCanvas();} setHealingMode(!healingActive); };
$('eoriginal').onclick = () => applyImageAppearance('original');
$('emagicColor').onclick = () => applyImageAppearance('magic');
$('eautoCrop').onclick = () => openImageCrop('auto');
$('efreeCrop').onclick = () => openImageCrop('manual');
$('imageCropCancelBottom').onclick = closeCrop;
$('epick').onchange = e => { if (e.target.files[0]) addImage(e.target.files[0]); e.target.value = ''; };
$('etxt').onclick = addText;
$('edone').onclick = () => { finalizeHealingOverlay(); close(); };
$('edel').onclick = () => { cur.items = cur.items.filter(i => i !== sel); sel.el.remove(); select(null); };
function updateAnnotationButtons() {
  for (const [id, mode] of [['ehighlight','highlight'],['erectangle','rectangle'],['efreehand','path']]) {
    const button = $(id); if (!button) continue;
    button.classList.toggle('active', annotationMode === mode);
    button.setAttribute('aria-pressed', String(annotationMode === mode));
  }
}
function setAnnotationMode(mode) {
  annotationMode = annotationMode === mode ? null : mode;
  if (annotationMode) annotationColor = mode === 'highlight' ? '#ffdf45' : mode === 'rectangle' ? '#e04444' : annotationColor;
  $('eanncol').value = annotationColor;
  updateAnnotationButtons();
  $('eannctl').hidden = !annotationMode && !(sel && (sel.type === 'shape' || sel.type === 'path'));
  $('emsg').textContent = annotationMode ? (mode === 'path' ? 'Draw on the page to add freehand ink.' : 'Drag on the page to add a ' + annotationMode + '.') : '';
}
function drawAnnotation(e) {
  const rect = $('stage').getBoundingClientRect();
  const startX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const startY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  const it = { type:'shape', shape:annotationMode, color: annotationColor, opacity: annotationMode === 'highlight' ? 0.34 : 1, x:startX, y:startY, w:0, h:0 };
  cur.items.push(it); mount(it); select(it);
  const move = ev => {
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
    it.x = Math.min(startX,x); it.y = Math.min(startY,y);
    it.w = Math.abs(x-startX); it.h = Math.abs(y-startY);
    place(it);
  };
  const finish = () => {
    removeEventListener('pointermove',move); removeEventListener('pointerup',finish);
    if (it.w < 0.006 || it.h < 0.006) { cur.items = cur.items.filter(item => item !== it); it.el.remove(); select(null); }
  };
  addEventListener('pointermove',move); addEventListener('pointerup',finish,{once:true});
}
$('ehighlight').onclick = () => setAnnotationMode('highlight');
$('erectangle').onclick = () => setAnnotationMode('rectangle');
$('efreehand').onclick = () => setAnnotationMode('path');
function drawFreehand(e) {
  const rect = $('stage').getBoundingClientRect();
  const point = ev => [Math.max(0,Math.min(1,(ev.clientX-rect.left)/rect.width)),Math.max(0,Math.min(1,(ev.clientY-rect.top)/rect.height))];
  const points = [point(e)];
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 1000 1000'); svg.setAttribute('preserveAspectRatio','none');
  svg.classList.add('drawing-preview');
  const line = document.createElementNS('http://www.w3.org/2000/svg','polyline');
  line.setAttribute('fill','none'); line.setAttribute('stroke',annotationColor);
  line.setAttribute('stroke-width','9'); line.setAttribute('stroke-linecap','round'); line.setAttribute('stroke-linejoin','round');
  svg.append(line); $('layer').append(svg);
  const paint = () => line.setAttribute('points',points.map(pt=>(pt[0]*1000)+','+(pt[1]*1000)).join(' '));
  paint();
  const move = ev => { points.push(point(ev)); paint(); };
  const finish = () => {
    removeEventListener('pointermove',move); removeEventListener('pointerup',finish); removeEventListener('pointercancel',finish);
    svg.remove();
    if (points.length < 2) return;
    const xs=points.map(pt=>pt[0]), ys=points.map(pt=>pt[1]);
    const x=Math.min(...xs), y=Math.min(...ys), w=Math.max(...xs)-x, h=Math.max(...ys)-y;
    if (w+h < 0.003) return;
    const it={type:'path',x,y,w:Math.max(w,0.002),h:Math.max(h,0.002),color:annotationColor,
      points:points.map(pt=>[(pt[0]-x)/Math.max(w,0.002),(pt[1]-y)/Math.max(h,0.002)])};
    cur.items.push(it); mount(it); select(it);
  };
  addEventListener('pointermove',move); addEventListener('pointerup',finish,{once:true}); addEventListener('pointercancel',finish,{once:true});
}
$('layer').onpointerdown = e => {
  if (annotationMode === 'path') { e.preventDefault(); e.stopPropagation(); drawFreehand(e); }
  else if (annotationMode) { e.preventDefault(); drawAnnotation(e); }
  else if (e.target === $('layer')) select(null);
};
$('eanncol').oninput = e => {
  annotationColor=e.target.value;
  if (sel && (sel.type === 'shape' || sel.type === 'path')) {
    sel.color=annotationColor;
    if (sel.type === 'shape') styleShape(sel);
    else sel.el.querySelector('polyline').setAttribute('stroke',annotationColor);
  }
};
$('eop').oninput = e => { sel.opacity = +e.target.value; sel.el.firstChild.style.opacity = sel.opacity; };
$('esz').oninput = e => { sel.size = Math.min(Math.max(+e.target.value || 12, 4), 300); place(sel); };
$('ecol').oninput = e => { if (sel?.type !== 'text') return; sel.color = e.target.value; place(sel); };
$('etxtbold').onclick = () => { if (sel?.type !== 'text') return; sel.bold = !sel.bold; sel.el.firstChild.style.fontWeight = sel.bold ? '700' : '400'; select(sel); };
$('etxtitalic').onclick = () => { if (sel?.type !== 'text') return; sel.italic = !sel.italic; sel.el.firstChild.style.fontStyle = sel.italic ? 'italic' : 'normal'; select(sel); };
$('etxtalign').onchange = e => { if (sel?.type !== 'text') return; sel.align = e.target.value; sel.el.firstChild.style.textAlign = sel.align; };
$('etxtfont').onchange = e => { if (sel?.type !== 'text') return; sel.fontFamily = e.target.value; sel.el.firstChild.style.fontFamily = sel.fontFamily === 'Times' ? '"Times New Roman", Times, serif' : sel.fontFamily === 'Courier' ? '"Courier New", Courier, monospace' : 'Arial, Helvetica, sans-serif'; };
$('etxtunderline').onclick = () => { if (sel?.type !== 'text') return; sel.underline = !sel.underline; sel.el.firstChild.style.textDecoration = [sel.underline ? 'underline' : '', sel.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ') || 'none'; select(sel); };
$('etxtstrike').onclick = () => { if (sel?.type !== 'text') return; sel.strikethrough = !sel.strikethrough; sel.el.firstChild.style.textDecoration = [sel.underline ? 'underline' : '', sel.strikethrough ? 'line-through' : ''].filter(Boolean).join(' ') || 'none'; select(sel); };

// Keeps items on the same spot of the page when the page is rotated 90 degrees clockwise.
export async function rotateItems(p) {
  const pg = await p.file.doc.getPage(p.idx + 1), v = pg.getViewport({ scale: 1, rotation: (pg.rotate + p.rot) % 360 });
  for (const it of p.items) {
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2, w = it.w * v.width / v.height, h = it.h * v.height / v.width;
    it.w = w; it.h = h; it.x = 1 - cy - w / 2; it.y = cx - h / 2;
  }
}

const map = (u, v, R, W, H) => R === 90 ? [v * W, u * H] : R === 180 ? [(1 - u) * W, v * H] : R === 270 ? [(1 - v) * W, (1 - u) * H] : [u * W, (1 - v) * H];
const clean = s => [...s].map(ch => { const c = ch.charCodeAt(0); return c > 255 || (c > 126 && c < 161) ? '?' : ch; }).join('');

// Draws a page's items onto the exported pdf-lib page, converting preview fractions to PDF points.
export async function drawItems(out, pg, p, font) {
  const { rgb, degrees } = PDFLib, R = ((pg.getRotation().angle % 360) + 360) % 360, { width: W, height: H } = pg.getSize();
  const vw = R % 180 ? H : W, vh = R % 180 ? W : H;
  for (const it of p.items) {
    if (it.type === 'image') {
      const img = it.mime === 'image/png' ? await out.embedPng(it.bytes) : await out.embedJpg(it.bytes);
      const [x, y] = map(it.x, it.y + it.h, R, W, H);
      pg.drawImage(img, { x, y, width: it.w * vw, height: it.h * vh, rotate: degrees(R), opacity: it.opacity });
    } else if (it.type === 'path') {
      const c=it.color, col=rgb(parseInt(c.slice(1,3),16)/255,parseInt(c.slice(3,5),16)/255,parseInt(c.slice(5,7),16)/255);
      for (let i=1;i<it.points.length;i++) {
        const a=it.points[i-1], b=it.points[i];
        const [x1,y1]=map(it.x+a[0]*it.w,it.y+a[1]*it.h,R,W,H);
        const [x2,y2]=map(it.x+b[0]*it.w,it.y+b[1]*it.h,R,W,H);
        pg.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},thickness:2.2,color:col});
      }
    } else if (it.type === 'shape') {
      const c = it.color, col = rgb(parseInt(c.slice(1,3),16)/255,parseInt(c.slice(3,5),16)/255,parseInt(c.slice(5,7),16)/255);
      const [x,y] = map(it.x,it.y+it.h,R,W,H);
      pg.drawRectangle({ x, y, width:it.w*vw, height:it.h*vh, rotate:degrees(R),
        color:it.shape === 'highlight' ? col : undefined,
        opacity:it.shape === 'highlight' ? it.opacity : 0,
        borderColor:it.shape === 'rectangle' ? col : undefined,
        borderWidth:it.shape === 'rectangle' ? 2 : 0 });
    } else {
      const c = it.color, col = rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
      const family = it.fontFamily || 'Helvetica';
      const style = it.bold && it.italic ? 'boldItalic' : it.bold ? 'bold' : it.italic ? 'italic' : 'normal';
      const fontNames = {
        Helvetica: { normal: 'Helvetica', bold: 'HelveticaBold', italic: 'HelveticaOblique', boldItalic: 'HelveticaBoldOblique' },
        Times: { normal: 'TimesRoman', bold: 'TimesRomanBold', italic: 'TimesRomanItalic', boldItalic: 'TimesRomanBoldItalic' },
        Courier: { normal: 'Courier', bold: 'CourierBold', italic: 'CourierOblique', boldItalic: 'CourierBoldOblique' }
      };
      const textFont = await out.embedFont(PDFLib.StandardFonts[fontNames[family]?.[style] || fontNames.Helvetica[style]]);
      it.text.split('\n').forEach((ln, i) => {
        const [x, y] = map(it.x, it.y + (0.93 + 1.2 * i) * it.size / vh, R, W, H);
        const line = clean(ln), width = textFont.widthOfTextAtSize(line, it.size);
        const boxWidth = it.w * vw;
        const tx = it.align === 'center' ? x + (boxWidth - width) / 2 : it.align === 'right' ? x + boxWidth - width : x;
        pg.drawText(line, { x: tx, y, size: it.size, font: textFont, color: col, rotate: degrees(R) });
        const alignOffset = it.align === 'center' ? (boxWidth - width) / 2 : it.align === 'right' ? boxWidth - width : 0;
        const lineU = it.x + alignOffset / vw, lineW = width / vw;
        const baselineV = it.y + (0.93 + 1.2 * i) * it.size / vh;
        const decoration = (v, thickness) => {
          const [sx, sy] = map(lineU, v, R, W, H), [ex, ey] = map(lineU + lineW, v, R, W, H);
          pg.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness, color: col });
        };
        if (it.underline && line.length) decoration(baselineV + 0.12 * it.size / vh, Math.max(0.5, it.size * 0.045));
        if (it.strikethrough && line.length) decoration(baselineV - 0.34 * it.size / vh, Math.max(0.5, it.size * 0.045));
      });
    }
  }
}


// Image crop tools: automatic content bounds and four-corner perspective correction.
let cropItem = null, cropMode = null, cropImage = null, cropPoints = [];
function imageFromItem(it) { return new Promise((resolve,reject)=>{ const im=new Image(); im.onload=()=>resolve(im); im.onerror=reject; im.src=it.url; }); }
function detectImageBounds(canvas) {
  const ctx=canvas.getContext('2d',{willReadFrequently:true}), w=canvas.width, h=canvas.height;
  const data=ctx.getImageData(0,0,w,h).data;
  const sample=(x,y)=>{const i=(y*w+x)*4;return [data[i],data[i+1],data[i+2]];};
  const corners=[[2,2],[w-3,2],[2,h-3],[w-3,h-3]].map(([x,y])=>sample(x,y));
  const bg=[0,1,2].map(k=>corners.reduce((s,c)=>s+c[k],0)/corners.length);
  let minX=w,minY=h,maxX=-1,maxY=-1;
  const step=Math.max(1,Math.floor(Math.max(w,h)/1400));
  for(let y=0;y<h;y+=step) for(let x=0;x<w;x+=step){
    const i=(y*w+x)*4, a=data[i+3]; if(a<12) continue;
    const d=Math.abs(data[i]-bg[0])+Math.abs(data[i+1]-bg[1])+Math.abs(data[i+2]-bg[2]);
    if(d>54){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
  }
  if(maxX<0 || (maxX-minX)<w*.08 || (maxY-minY)<h*.08) return [0,0,w,h];
  const pad=Math.max(2,Math.round(Math.min(w,h)*.006));
  return [Math.max(0,minX-pad),Math.max(0,minY-pad),Math.min(w,maxX+pad),Math.min(h,maxY+pad)];
}
function solveLinear(A,b){
  const n=b.length, m=A.map((r,i)=>[...r,b[i]]);
  for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(m[r][c])>Math.abs(m[p][c]))p=r;
    [m[c],m[p]]=[m[p],m[c]]; if(Math.abs(m[c][c])<1e-10) throw Error('Invalid crop corners');
    const d=m[c][c];for(let j=c;j<=n;j++)m[c][j]/=d;
    for(let r=0;r<n;r++)if(r!==c){const f=m[r][c];for(let j=c;j<=n;j++)m[r][j]-=f*m[c][j];}}
  return m.map(r=>r[n]);
}
function perspectiveWarp(source, pts){
  const [tl,tr,br,bl]=pts;
  const width=Math.max(2,Math.round(Math.max(Math.hypot(tr[0]-tl[0],tr[1]-tl[1]),Math.hypot(br[0]-bl[0],br[1]-bl[1]))));
  const height=Math.max(2,Math.round(Math.max(Math.hypot(bl[0]-tl[0],bl[1]-tl[1]),Math.hypot(br[0]-tr[0],br[1]-tr[1]))));
  const dst=[[0,0],[width-1,0],[width-1,height-1],[0,height-1]], A=[], b=[];
  pts.forEach(([x,y],i)=>{const [u,v]=dst[i];A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v);});
  const q=solveLinear(A,b), out=document.createElement('canvas');out.width=width;out.height=height;
  const src=source.getContext('2d',{willReadFrequently:true}).getImageData(0,0,source.width,source.height);
  const result=out.getContext('2d').createImageData(width,height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const den=q[6]*x+q[7]*y+1, sx=(q[0]*x+q[1]*y+q[2])/den, sy=(q[3]*x+q[4]*y+q[5])/den;
    const ix=Math.max(0,Math.min(source.width-1,Math.round(sx))),iy=Math.max(0,Math.min(source.height-1,Math.round(sy)));
    const si=(iy*source.width+ix)*4,di=(y*width+x)*4;
    result.data[di]=src.data[si];result.data[di+1]=src.data[si+1];result.data[di+2]=src.data[si+2];result.data[di+3]=src.data[si+3];
  }
  out.getContext('2d').putImageData(result,0,0);return out;
}
function closeCrop(){ $('imageCropDialog').hidden=true; cropItem=null; cropImage=null; }
async function openImageCrop(mode){
  if(!sel || sel.type!=='image') return;
  cropItem=sel;cropMode=mode;cropImage=await imageFromItem(sel);
  const c=$('imageCropCanvas'), maxW=Math.min(innerWidth-48,900), maxH=Math.min(innerHeight-220,650);
  const ratio=Math.min(maxW/cropImage.naturalWidth,maxH/cropImage.naturalHeight,1);
  c.width=Math.max(1,Math.round(cropImage.naturalWidth*ratio));c.height=Math.max(1,Math.round(cropImage.naturalHeight*ratio));
  c.getContext('2d').drawImage(cropImage,0,0,c.width,c.height);
  const bounds=detectImageBounds(c);
  cropPoints=mode==='auto'?[[bounds[0],bounds[1]],[bounds[2],bounds[1]],[bounds[2],bounds[3]],[bounds[0],bounds[3]]]:[[0,0],[c.width,0],[c.width,c.height],[0,c.height]];
  $('imageCropTitle').textContent=mode==='auto'?'Automatic crop':'Free perspective crop';
  $('imageCropHint').textContent=mode==='auto'?'Detected image boundaries. Adjust the corners if needed, then apply.':'Drag each corner independently to outline the area. The result will be straightened into a rectangle.';
  $('imageCropDialog').hidden=false;renderCropOverlay();
}
function renderCropOverlay(){
  const svg=$('imageCropOverlay'),c=$('imageCropCanvas');svg.setAttribute('viewBox',`0 0 ${c.width} ${c.height}`);svg.replaceChildren();
  const ns='http://www.w3.org/2000/svg',poly=document.createElementNS(ns,'polygon');
  poly.setAttribute('fill','rgba(49,95,232,.13)');poly.setAttribute('stroke','#315fe8');poly.setAttribute('stroke-width',Math.max(2,c.width/300));svg.append(poly);
  const handles=cropPoints.map(()=>{const g=document.createElementNS(ns,'circle');g.setAttribute('r',Math.max(7,c.width/65));g.setAttribute('fill','#fff');g.setAttribute('stroke','#315fe8');g.setAttribute('stroke-width',Math.max(2,c.width/280));g.style.cursor='grab';svg.append(g);return g;});
  let active=-1;
  const update=()=>{poly.setAttribute('points',cropPoints.map(p=>p.join(',')).join(' '));cropPoints.forEach((p,i)=>{handles[i].setAttribute('cx',p[0]);handles[i].setAttribute('cy',p[1]);});};
  handles.forEach((g,i)=>g.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();active=i;g.setPointerCapture(e.pointerId);}));
  svg.onpointermove=e=>{if(active<0)return;const rect=svg.getBoundingClientRect();cropPoints[active]=[Math.max(0,Math.min(c.width,(e.clientX-rect.left)*c.width/rect.width)),Math.max(0,Math.min(c.height,(e.clientY-rect.top)*c.height/rect.height))];update();};
  svg.onpointerup=svg.onpointercancel=()=>{active=-1;};
  update();
}
$('imageCropCancel').onclick=closeCrop;
$('imageCropApply').onclick=async()=>{
  try{
    const src=document.createElement('canvas');src.width=cropImage.naturalWidth;src.height=cropImage.naturalHeight;src.getContext('2d').drawImage(cropImage,0,0);
    const sx=cropImage.naturalWidth/$('imageCropCanvas').width,sy=cropImage.naturalHeight/$('imageCropCanvas').height;
    const pts=cropPoints.map(([x,y])=>[x*sx,y*sy]);
    const out=perspectiveWarp(src,pts),blob=await new Promise(resolve=>out.toBlob(resolve,'image/png'));
    if(!blob)throw Error('Could not create the cropped image.');
    cropItem.bytes=new Uint8Array(await blob.arrayBuffer());cropItem.mime='image/png';cropItem.originalBytes=new Uint8Array(cropItem.bytes);cropItem.originalMime='image/png';cropItem.magicBytes=null;cropItem.appearance='original';cropItem.url=URL.createObjectURL(blob);
    cropItem.ar=out.height/out.width;cropItem.w=Math.min(cropItem.w,1-cropItem.x);cropItem.h=cropItem.w*cropItem.ar*vis.width/vis.height;
    if(cropItem.y+cropItem.h>1)cropItem.y=Math.max(0,1-cropItem.h);
    const im=cropItem.el.querySelector('img');im.src=cropItem.url;place(cropItem);closeCrop();$('emsg').textContent='Image crop applied. Choose Done to keep it in the PDF.';
  }catch(err){$('emsg').textContent=err.message||'Unable to crop this image.';}
};
