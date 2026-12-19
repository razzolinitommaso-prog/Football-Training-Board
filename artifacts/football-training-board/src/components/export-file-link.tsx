import type {AnchorHTMLAttributes} from "react";
import {downloadDocument} from "@/lib/document-files";
import {showDownloadError} from "@/lib/export-download";
import {withApi} from "@/lib/api-base";
/** HTTP links already download natively; embedded documents need the shared transport. */
export function ExportFileLink({href,download,onClick,...props}:AnchorHTMLAttributes<HTMLAnchorElement>){
  return <a {...props} href={href} download={download} onClick={event=>{
    onClick?.(event);
    if(event.defaultPrevented||!href)return;
    if(/^\/api\/(?:tournament-documents\/\d+|shared-tournaments\/\d+\/documents\/\d+)\/content$/.test(href)){
      event.preventDefault();
      void fetch(withApi(href),{credentials:"include"}).then(async response=>{
        if(!response.ok)throw Error("Documento non disponibile.");
        const {dataUrl}=await response.json();
        return downloadDocument(dataUrl,typeof download==="string"?download:"documento");
      }).catch(showDownloadError);
      return;
    }
    if(!href.startsWith("data:"))return;
    event.preventDefault();
    try{void downloadDocument(href,typeof download==="string"?download:"documento");}catch(error){showDownloadError(error);}
  }}/>;
}
