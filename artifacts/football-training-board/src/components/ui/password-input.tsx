import * as React from "react";
import {Eye,EyeOff} from "lucide-react";
import {Input} from "./input";
import {cn} from "@/lib/utils";

export const PasswordInput=React.forwardRef<HTMLInputElement,Omit<React.ComponentProps<typeof Input>,"type">>(
  ({className,id,disabled,...props},ref)=>{
    const generatedId=React.useId(),inputId=id??generatedId;
    const [visible,setVisible]=React.useState(false);
    return <div className="relative min-w-0 w-full">
      <Input {...props} id={inputId} ref={ref} disabled={disabled} type={visible?"text":"password"} className={cn(className,"pr-11")} />
      <button type="button" aria-label={visible?"Nascondi password":"Mostra password"} aria-controls={inputId} aria-pressed={visible} disabled={disabled}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        onMouseDown={event=>event.preventDefault()} onClick={()=>setVisible(value=>!value)}>
        {visible?<EyeOff className="h-4 w-4" aria-hidden="true"/>:<Eye className="h-4 w-4" aria-hidden="true"/>}
      </button>
    </div>;
  });
PasswordInput.displayName="PasswordInput";
