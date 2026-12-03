export type OcrBox = {x0:number;y0:number;x1:number;y1:number};
type OcrWord = {text:string;bbox:OcrBox};
export type OcrTableLine = {text:string;bbox:OcrBox;words?:OcrWord[]};
export type OcrTableData = {text?:string;lines?:OcrTableLine[];blocks?:{paragraphs?:{lines?:OcrTableLine[]}[]}[]};
export function ocrTableLines(data:OcrTableData):OcrTableLine[] {
  return data.lines?.length ? data.lines : (data.blocks ?? []).flatMap(block=>(block.paragraphs ?? []).flatMap(paragraph=>paragraph.lines ?? []));
}
/** Recover a table only when its header was actually read. No poster-specific coordinates. */
export function tournamentTableTop(data:OcrTableData):number|null {
  const header=ocrTableLines(data).find(line=>/\bGARA\b|\bCAMPO\b.*\bORA\b/i.test(line.text));
  return header ? header.bbox.y1 : null;
}
const clean=(value:string)=>value.replace(/^[^\p{L}]+|[^\p{L}\p{N}]+$/gu,"").replace(/\s+/g," ").replace(/\s+[a-zàèéìòù]$/u,"").trim();
/** Read the two team columns around the repeated separator, retaining complete names. */
export function readOcrFixtureTable(data:OcrTableData) {
  const lines=ocrTableLines(data);
  const timed=lines.flatMap(line=>{
    const words=line.words ?? [],time=words.find(word=>/^\d{1,2}[:.]\d{2}$/.test(word.text));
    if(!time)return [];
    const [hour,minute]=time.text.replace(".",":").split(":").map(Number);
    const field=words.find(word=>word.bbox.x1<time.bbox.x0 && /^\d{1,2}$/.test(word.text));
    if(!field || hour>23 || minute>59)return [];
    return [{words,time,field:field.text,hour,minute}];
  });
  const separators=timed.flatMap(row=>row.words.filter(word=>/^[-–—=]$/.test(word.text) && word.bbox.x0>row.time.bbox.x1).map(word=>(word.bbox.x0+word.bbox.x1)/2)).sort((a,b)=>a-b);
  if(timed.length<4 || separators.length<3)return [];
  const middle=separators[Math.floor(separators.length/2)];
  const rows=timed.flatMap(row=>{
    const left=row.words.filter(word=>word.bbox.x0>row.time.bbox.x1 && word.bbox.x1<middle-8);
    const right=row.words.filter(word=>word.bbox.x0>middle+8);
    const homeTeam=clean(left.map(word=>word.text).join(" ")),awayTeam=clean(right.map(word=>word.text).join(" "));
    if(homeTeam.length<3 || awayTeam.length<3 || homeTeam===awayTeam)return [];
    return [{homeTeam,awayTeam,field:row.field,time:`${String(row.hour).padStart(2,"0")}:${String(row.minute).padStart(2,"0")}`}];
  });
  const frequency=new Map<string,number>();
  for(const row of rows)for(const name of [row.homeTeam,row.awayTeam])frequency.set(name,(frequency.get(name)??0)+1);
  const canonical=(name:string)=>{
    if((frequency.get(name)??0)>1)return name;
    const matches=[...frequency].filter(([candidate,count])=>count>=2 && name.startsWith(candidate+" ") && /^[^\s]{1,2}$/.test(name.slice(candidate.length).trim()));
    return matches.length===1 ? matches[0][0] : name;
  };
  return rows.map(row=>({...row,homeTeam:canonical(row.homeTeam),awayTeam:canonical(row.awayTeam)}));
}

export async function recoverOcrFixtureTable(imageUrl:string,initial:OcrTableData,worker:{recognize:(image:unknown,options?:unknown,output?:unknown)=>Promise<{data:OcrTableData}>}) {
  const top=tournamentTableTop(initial);
  if(top===null)return [];
  const image=new Image();image.src=imageUrl;await image.decode();
  if(top<=0 || top>=image.height)return [];
  const scale=Math.min(4,2400/image.width);
  const canvas=document.createElement("canvas");canvas.width=Math.ceil(image.width*scale);canvas.height=Math.ceil((image.height-top)*scale);
  if(canvas.width*canvas.height>20_000_000)return [];
  const context=canvas.getContext("2d");if(!context)return [];
  context.fillStyle="#fff";context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,top,image.width,image.height-top,0,0,canvas.width,canvas.height);
  const result=await worker.recognize(canvas.toDataURL("image/png"),{}, {text:true,blocks:true});
  return readOcrFixtureTable(result.data);
}
