export type OcrBox = {x0:number;y0:number;x1:number;y1:number};
type OcrWord = {text:string;bbox:OcrBox};
export type OcrTableLine = {text:string;bbox:OcrBox;words?:OcrWord[]};
export type OcrTableData = {text?:string;lines?:OcrTableLine[];blocks?:{paragraphs?:{lines?:OcrTableLine[]}[]}[]};
export function ocrTableLines(data:OcrTableData):OcrTableLine[] {
  return data.lines?.length ? data.lines : (data.blocks ?? []).flatMap(block=>(block.paragraphs ?? []).flatMap(paragraph=>paragraph.lines ?? []));
}
export function ocrFixtureTimeAnchors(data:OcrTableData) {
  const times=ocrTableLines(data).flatMap(line=>(line.words??[]).filter(w=>/^\d{1,2}[:.]\d{2}$/.test(w.text)));
  const anchors=new Set<OcrWord>();
  for(const anchor of times){
    const column=times.filter(w=>Math.abs(w.bbox.x0-anchor.bbox.x0)<=Math.max(12,(anchor.bbox.y1-anchor.bbox.y0)*1.5));
    if(column.length<4)continue;
    const heights=column.map(w=>w.bbox.y1-w.bbox.y0).sort((a,b)=>a-b),height=heights[Math.floor(heights.length/2)];
    for(const word of column)if(word.bbox.y1-word.bbox.y0<=height*2)anchors.add(word);
  }
  return [...anchors];
}
/** Locate a table by its header or repeated time columns, without page-specific coordinates. */
export function tournamentTableTop(data:OcrTableData):number|null {
  const header=ocrTableLines(data).find(line=>/\bGARA\b|\bCAMPO\b.*\bORA\b/i.test(line.text));
  if(header)return header.bbox.y1;
  // Illustrated headers are often unreadable. A repeated vertical time column
  // locates the table without relying on titles, team names or page coordinates.
  const best=ocrFixtureTimeAnchors(data);
  if(!best||best.length<4)return null;
  const heights=best.map(w=>w.bbox.y1-w.bbox.y0).sort((a,b)=>a-b),height=heights[Math.floor(heights.length/2)];
  const body=best.filter(w=>w.bbox.y1-w.bbox.y0<=height*2);
  return body.length>=4?Math.max(0,Math.min(...body.map(w=>w.bbox.y0))-height):null;
}
const clean=(value:string)=>value.replace(/^[^\p{L}]+|[^\p{L}\p{N}]+$/gu,"").replace(/\s+/g," ").replace(/\s+[a-zàèéìòù]$/u,"").trim();
/** Read the two team columns around the repeated separator, retaining complete names. */
export function readOcrFixtureTable(data:OcrTableData) {
  const lines=ocrTableLines(data);
  const anchors=new Set(ocrFixtureTimeAnchors(data));
  const timed=lines.flatMap(line=>{
    const words=line.words ?? [],time=words.find(word=>anchors.has(word));
    if(!time)return [];
    const [hour,minute]=time.text.replace(".",":").split(":").map(Number);
    const field=words.find(word=>word.bbox.x1<time.bbox.x0 && /^\d{1,2}$/.test(word.text));
    if(hour>23 || minute>59)return [];
    return [{words,time,field:field?.text??'',hour,minute}];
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
  const original=readOcrFixtureTable(initial);
  const top=tournamentTableTop(initial);
  if(top===null)return original;
  const image=new Image();image.src=imageUrl;await image.decode();
  if(top<=0 || top>=image.height)return [];
  const scale=Math.min(4,2400/image.width);
  const canvas=document.createElement("canvas");canvas.width=Math.ceil(image.width*scale);canvas.height=Math.ceil((image.height-top)*scale);
  if(canvas.width*canvas.height>20_000_000)return [];
  const context=canvas.getContext("2d");if(!context)return [];
  context.fillStyle="#fff";context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(image,0,top,image.width,image.height-top,0,0,canvas.width,canvas.height);
  const result=await worker.recognize(canvas.toDataURL("image/png"),{}, {text:true,blocks:true});
  const enlarged=readOcrFixtureTable(result.data);
  // Resampling can improve small text but also merge grid lines and digits.
  // Retain the better observation instead of replacing readable rows with noise.
  const quality=(rows:typeof original)=>rows.length*100+rows.filter(row=>row.field).length;
  return quality(enlarged)>=quality(original)?enlarged:original;
}

/** Recover field labels only when repeated simultaneous rounds independently establish their order. */
export function recoverScannedFieldLabels(rows: ReturnType<typeof readOcrFixtureTable>, data: OcrTableData) {
  const anchors = new Set(ocrFixtureTimeAnchors(data));
  const observations = ocrTableLines(data).flatMap(line => {
    const time = line.words?.find(word => anchors.has(word));
    if (!time) return [];
    const field = line.words?.filter(word => word.bbox.x1 < time.bbox.x0).at(-1);
    return [{ field: field?.text ?? "", confidence: (field as OcrWord & { confidence?: number } | undefined)?.confidence ?? 100 }];
  });
  const result = rows.map(row => ({ ...row }));
  if (observations.length !== result.length) return rows;
  for (const [index, row] of result.entries()) {
    const observed = observations[index].field.match(/^([0-9]{1,2})[);,.]?$/);
    if (!row.field && observed) row.field = observed[1];
  }
  const rounds: number[][] = [];
  for (const [index, row] of result.entries()) {
    if (index === 0 || result[index - 1].time !== row.time) rounds.push([]);
    rounds.at(-1)!.push(index);
  }
  const sequences = new Map<string, number>();
  for (const round of rounds) {
    const fields = round.map(index => result[index].field);
    if (fields.length < 2 || fields.some(field => !field) || new Set(fields).size !== fields.length) continue;
    const key = JSON.stringify(fields);
    sequences.set(key, (sequences.get(key) ?? 0) + 1);
  }
  for (const round of rounds) {
    const candidates = [...sequences].filter(([key, count]) => count >= 3 && JSON.parse(key).length === round.length);
    if (candidates.length !== 1) continue;
    const expected: string[] = JSON.parse(candidates[0][0]);
    const aligned = round.filter((index, position) => result[index].field === expected[position]).length;
    if (aligned < Math.max(2, round.length - 2)) continue;
    if (round.some((index, position) => {
      const field = result[index].field;
      return field && field !== expected[position] && (expected.includes(field) || observations[index].confidence >= 85);
    })) continue;
    for (const [position, index] of round.entries()) {
      if (!result[index].field || !expected.includes(result[index].field)) result[index].field = expected[position];
    }
  }
  return result;
}
