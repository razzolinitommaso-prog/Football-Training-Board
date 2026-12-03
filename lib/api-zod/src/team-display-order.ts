/** Display order only: category first, then the year within that category. */
export type TeamOrderLabel = { name?: string | null; category?: string | null; ageGroup?: string | null };
const normalized = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function category(value:string) {
 const text=normalized(value);
 const groups=[/piccoli amici/,/primi calci/,/pulcini/,/esordienti/,/giovanissimi/,/allievi|alievi/,/juniores|juniors/,/prima squadra/];
 const index=groups.findIndex(pattern=>pattern.test(text));return index<0?99:index;
}
function year(value:string) {
 const text=normalized(value);
 if(/\b(?:1\s*[°ºoª]?|primo|prima)\s*anno\b/.test(text))return 1;
 if(/\b(?:2\s*[°ºoª]?|secondo|seconda)\s*anno\b/.test(text))return 2;
 return 99;
}
export function compareTeamCategories(a:TeamOrderLabel,b:TeamOrderLabel):number {
 const label=(team:TeamOrderLabel)=>[team.name,team.category].filter(Boolean).join(' ');
 const rank=category(label(a))-category(label(b));if(rank)return rank;
 const teamYear=(team:TeamOrderLabel)=>[team.name,team.category,team.ageGroup].map(value=>year(value??'')).find(rank=>rank!==99)??99;
 const yearRank=teamYear(a),otherYear=teamYear(b);
 return yearRank-otherYear||(a.name??a.category??'').localeCompare(b.name??b.category??'','it',{numeric:true,sensitivity:'base'});
}
