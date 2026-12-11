const $ = id => document.getElementById(id);
const workspace = $('imageCropWorkspace');
const picker = $('imageCropWorkspacePicker');
const canvas = $('imageCropEditorCanvas');
const overlay = $('imageCropEditorOverlay');
const stage = $('imageCropEditorStage');
const wrap = $('imageCropEditorCanvasWrap');
const empty = $('imageCropEditorEmpty');
let sourceImage = null;
let sourceName = 'image';
let points = [];
let mode = 'auto';
let appearance = 'original';
let previewScale = 1;

function status(message,error=false){const el=$('imageCropWorkspaceStatus');el.textContent=message;el.classList.toggle('error',error);}
function setHomeState(){const conversion=$('conversionWorkspace'),pdfWorkspace=$('documentWorkspace');const active=!workspace.hidden;document.body.classList.toggle('image-crop-workspace-active',active);if(active){$('homeHub').hidden=true;if(conversion)conversion.hidden=true;if(pdfWorkspace)pdfWorkspace.hidden=true;}}
function openWorkspace(){workspace.hidden=false;setHomeState();status('Choose an image to begin.');picker.value='';picker.click();}
function releaseCurrentImage(){if(sourceImage?.src?.startsWith('blob:'))URL.revokeObjectURL(sourceImage.src);}
function closeWorkspace(){releaseCurrentImage();workspace.hidden=true;document.body.classList.remove('image-crop-workspace-active');$('homeHub').hidden=false;sourceImage=null;points=[];picker.value='';wrap.hidden=true;empty.hidden=false;setControls(false);$('imageCropFileName').textContent='Upload an image to begin';$('imageCropDimensions').textContent='No image selected';}
function setControls(enabled){for(const id of ['imageCropAuto','imageCropFree','imageCropOriginal','imageCropMagic','imageCropApplyWorkspace','imageCropDownload','imageCropDownloadTop'])$(id).disabled=!enabled;}
function drawImagePreview(){
 if(!sourceImage)return;
 previewScale=Math.min(1,900/sourceImage.naturalWidth,650/sourceImage.naturalHeight);
 canvas.width=Math.max(1,Math.round(sourceImage.naturalWidth*previewScale));canvas.height=Math.max(1,Math.round(sourceImage.naturalHeight*previewScale));
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(sourceImage,0,0,canvas.width,canvas.height);
 if(appearance==='magic')applyMagicPixels(ctx,canvas.width,canvas.height);
 wrap.hidden=false;empty.hidden=true;
 overlay.setAttribute('viewBox',`0 0 ${canvas.width} ${canvas.height}`);
 overlay.setAttribute('preserveAspectRatio','none');
 renderOverlay();
 $('imageCropDimensions').textContent=`${sourceImage.naturalWidth.toLocaleString()} × ${sourceImage.naturalHeight.toLocaleString()} px`;
}
function applyMagicPixels(ctx,w,h){
 const pixels=ctx.getImageData(0,0,w,h),d=pixels.data;
 for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2],lum=.2126*r+.7152*g+.0722*b;const contrast=v=>Math.max(0,Math.min(255,(v-128)*1.22+128));const base=contrast(lum),lift=Math.max(0,Math.min(.24,(lum-185)/290));d[i]=Math.min(255,base+(contrast(r)-base)*1.18+(255-base)*lift);d[i+1]=Math.min(255,base+(contrast(g)-base)*1.18+(255-base)*lift);d[i+2]=Math.min(255,base+(contrast(b)-base)*1.18+(255-base)*lift);}
 ctx.putImageData(pixels,0,0);
}
function sampleBounds(c){
 const ctx=c.getContext('2d',{willReadFrequently:true}),w=c.width,h=c.height,d=ctx.getImageData(0,0,w,h).data;
 const sample=(x,y)=>{const i=(y*w+x)*4;return[d[i],d[i+1],d[i+2]];};
 const corners=[[2,2],[w-3,2],[2,h-3],[w-3,h-3]].map(([x,y])=>sample(Math.max(0,x),Math.max(0,y)));
 const bg=[0,1,2].map(k=>corners.reduce((sum,p)=>sum+p[k],0)/4);
 let minX=w,minY=h,maxX=-1,maxY=-1;const step=Math.max(1,Math.floor(Math.max(w,h)/1400));
 for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const i=(y*w+x)*4;if(d[i+3]<12)continue;const delta=Math.abs(d[i]-bg[0])+Math.abs(d[i+1]-bg[1])+Math.abs(d[i+2]-bg[2]);if(delta>54){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}}
 if(maxX<0||(maxX-minX)<w*.08||(maxY-minY)<h*.08)return[0,0,w,h];
 const pad=Math.max(2,Math.round(Math.min(w,h)*.006));return[Math.max(0,minX-pad),Math.max(0,minY-pad),Math.min(w,maxX+pad),Math.min(h,maxY+pad)];
}
function setCropMode(next){
 mode=next;
 if(!sourceImage)return;
 if(mode==='auto'){const b=sampleBounds(canvas);points=[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]];}
 else points=[[0,0],[canvas.width,0],[canvas.width,canvas.height],[0,canvas.height]];
 $('imageCropAuto').classList.toggle('active',mode==='auto');$('imageCropFree').classList.toggle('active',mode==='free');
 renderOverlay();status(mode==='auto'?'Automatic crop area detected. Adjust the corners if needed.':'Drag each corner to outline the area you want to keep.');
}
function renderOverlay(){
 overlay.replaceChildren();if(!points.length)return;
 const ns='http://www.w3.org/2000/svg',poly=document.createElementNS(ns,'polygon');poly.setAttribute('fill','rgba(49,95,232,.14)');poly.setAttribute('stroke','#315fe8');poly.setAttribute('stroke-width',Math.max(2,canvas.width/300));overlay.append(poly);
 const handles=points.map(()=>{const c=document.createElementNS(ns,'circle');c.setAttribute('r',Math.max(8,canvas.width/65));c.setAttribute('fill','#fff');c.setAttribute('stroke','#315fe8');c.setAttribute('stroke-width',Math.max(2,canvas.width/280));c.style.cursor='grab';overlay.append(c);return c;});
 const update=()=>{poly.setAttribute('points',points.map(p=>p.join(',')).join(' '));points.forEach((p,i)=>{handles[i].setAttribute('cx',p[0]);handles[i].setAttribute('cy',p[1]);});};let active=-1;
 handles.forEach((handle,i)=>handle.addEventListener('pointerdown',e=>{e.preventDefault();active=i;handle.setPointerCapture(e.pointerId);}));
 overlay.onpointermove=e=>{if(active<0)return;const r=overlay.getBoundingClientRect();points[active]=[Math.max(0,Math.min(canvas.width,(e.clientX-r.left)*canvas.width/r.width)),Math.max(0,Math.min(canvas.height,(e.clientY-r.top)*canvas.height/r.height))];update();};
 overlay.onpointerup=overlay.onpointercancel=()=>{active=-1;};update();
}
function solveLinear(A,b){const n=b.length,m=A.map((r,i)=>[...r,b[i]]);for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(m[r][c])>Math.abs(m[p][c]))p=r;[m[c],m[p]]=[m[p],m[c]];if(Math.abs(m[c][c])<1e-10)throw Error('Invalid crop corners. Please adjust them.');const d=m[c][c];for(let j=c;j<=n;j++)m[c][j]/=d;for(let r=0;r<n;r++)if(r!==c){const f=m[r][c];for(let j=c;j<=n;j++)m[r][j]-=f*m[c][j];}}return m.map(r=>r[n]);}
function perspectiveWarp(source,pts){
 const [tl,tr,br,bl]=pts,w=Math.max(2,Math.round(Math.max(Math.hypot(tr[0]-tl[0],tr[1]-tl[1]),Math.hypot(br[0]-bl[0],br[1]-bl[1])))),h=Math.max(2,Math.round(Math.max(Math.hypot(bl[0]-tl[0],bl[1]-tl[1]),Math.hypot(br[0]-tr[0],br[1]-tr[1]))));
 if(w*h>50000000)throw Error('The selected crop is too large to process on this device.');
 const dst=[[0,0],[w-1,0],[w-1,h-1],[0,h-1]],A=[],b=[];pts.forEach(([x,y],i)=>{const[u,v]=dst[i];A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v);});
 const q=solveLinear(A,b),out=document.createElement('canvas');out.width=w;out.height=h;
 const src=source.getContext('2d',{willReadFrequently:true}).getImageData(0,0,source.width,source.height),result=out.getContext('2d').createImageData(w,h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const den=q[6]*x+q[7]*y+1,sx=(q[0]*x+q[1]*y+q[2])/den,sy=(q[3]*x+q[4]*y+q[5])/den,ix=Math.max(0,Math.min(source.width-1,Math.round(sx))),iy=Math.max(0,Math.min(source.height-1,Math.round(sy))),si=(iy*source.width+ix)*4,di=(y*w+x)*4;result.data[di]=src.data[si];result.data[di+1]=src.data[si+1];result.data[di+2]=src.data[si+2];result.data[di+3]=src.data[si+3];}
 out.getContext('2d').putImageData(result,0,0);return out;
}
async function loadImage(file){
 if(!file||!file.type.startsWith('image/')){status('Please choose a supported image file.',true);return;}
 const url=URL.createObjectURL(file),img=new Image();img.src=url;
 try{await img.decode();}catch{URL.revokeObjectURL(url);status('Could not read this image. Try another file.',true);return;}
 if(sourceImage?.src?.startsWith('blob:'))URL.revokeObjectURL(sourceImage.src);
 sourceImage=img;sourceName=file.name.replace(/\.[^.]+$/,'')||'image';appearance='original';points=[];
 $('imageCropFileName').textContent=file.name;setControls(true);drawImagePreview();setCropMode('auto');status('Image ready. Adjust the crop and apply it, or download the original.');
}
async function applyCrop(){
 if(!sourceImage||points.length!==4)return;
 try{
 const full=document.createElement('canvas');full.width=sourceImage.naturalWidth;full.height=sourceImage.naturalHeight;full.getContext('2d').drawImage(sourceImage,0,0);
 const sx=sourceImage.naturalWidth/canvas.width,sy=sourceImage.naturalHeight/canvas.height;
 const result=perspectiveWarp(full,points.map(([x,y])=>[x*sx,y*sy]));
 const previousSource=sourceImage;sourceImage=new Image();sourceImage.src=result.toDataURL('image/png');await sourceImage.decode();if(previousSource?.src?.startsWith('blob:'))URL.revokeObjectURL(previousSource.src);
 appearance='original';drawImagePreview();setCropMode('auto');status('Crop applied. You can crop again, enhance the image, or download it.');
 }catch(err){status(err.message||'Unable to crop this image.',true);}
}
async function downloadImage(){
 if(!sourceImage)return;
 const out=document.createElement('canvas');out.width=sourceImage.naturalWidth;out.height=sourceImage.naturalHeight;
 const ctx=out.getContext('2d',{willReadFrequently:true});ctx.drawImage(sourceImage,0,0);if(appearance==='magic')applyMagicPixels(ctx,out.width,out.height);
 const mime=$('imageCropFormat').value;if(mime==='image/jpeg'){const bg=document.createElement('canvas');bg.width=out.width;bg.height=out.height;const bctx=bg.getContext('2d');bctx.fillStyle='#fff';bctx.fillRect(0,0,bg.width,bg.height);bctx.drawImage(out,0,0);out.width=bg.width;out.height=bg.height;out.getContext('2d').drawImage(bg,0,0);}
 const blob=await new Promise(resolve=>out.toBlob(resolve,mime,.94));if(!blob){status('Could not create the download.',true);return;}
 const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=sourceName+'-cropped.'+(mime==='image/jpeg'?'jpg':'png');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status('Your cropped image download has started.');
}
$('imageCropChoose').onclick=()=>picker.click();$('imageCropEmptyChoose').onclick=()=>picker.click();$('imageCropBack').onclick=closeWorkspace;
$('imageCropAuto').onclick=()=>setCropMode('auto');$('imageCropFree').onclick=()=>setCropMode('free');
$('imageCropApplyWorkspace').onclick=applyCrop;
$('imageCropOriginal').onclick=()=>{appearance='original';$('imageCropOriginal').classList.add('active');$('imageCropMagic').classList.remove('active');drawImagePreview();status('Original appearance selected.');};
$('imageCropMagic').onclick=()=>{appearance='magic';$('imageCropMagic').classList.add('active');$('imageCropOriginal').classList.remove('active');drawImagePreview();status('Magic Color preview applied.');};
$('imageCropDownload').onclick=downloadImage;$('imageCropDownloadTop').onclick=downloadImage;
picker.addEventListener('change',async()=>{const file=picker.files?.[0];picker.value='';if(file)await loadImage(file);});
stage.addEventListener('dragover',e=>{e.preventDefault();stage.classList.add('dragover');});stage.addEventListener('dragleave',()=>stage.classList.remove('dragover'));
stage.addEventListener('drop',async e=>{e.preventDefault();stage.classList.remove('dragover');const file=e.dataTransfer.files?.[0];if(file)await loadImage(file);});
window.AtlasPDFOpenImageCrop=openWorkspace;
