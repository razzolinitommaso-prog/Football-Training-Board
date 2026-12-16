import { KitProductPhoto } from "@/components/warehouse-kit-catalog";
import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollableSelect } from "@/components/ui/scrollable-select";
import { useAuth } from "@/hooks/use-auth";
import { euroCents, euroToCents, familyApi, shortDay } from "@/lib/family-actions";

type Item = { id:number; name:string; code:string; size:string | null; unitCents:number; photo?:string | null };
type Order = {
  photo?:string | null;
  id:number; name:string; size:string | null; player:string; quantity:number; originalCents:number; proposedCents:number | null;
  dueDate:string | null; state:"processing" | "requote" | "accepted" | "ready" | "delivered" | "cancelled";
  canPrepare:boolean; canOrder:boolean; canReceive:boolean; canRestore:boolean;
  canRequestCancel:boolean; canRequestReturn:boolean;
  changeKind:"cancel" | "return" | null; changeStatus:"pending" | "approved" | "rejected" | null; changeReason:string | null;
};
const searchKey = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("it").trim().replace(/\s+/g, " ");

const labels = {
  processing:"In lavorazione", requote:"Nuovo prezzo da confermare", accepted:"Ordine accettato", ready:"Pronto per il ritiro", delivered:"Consegnato", cancelled:"Annullato",
};

function StaffReview({ order, disabled, save }: {
  order:Order; disabled:boolean; save:(amountCents:number,dueDate:string | null) => void;
}) {
  const [amount,setAmount] = useState(((order.proposedCents ?? order.originalCents) / 100).toFixed(2));
  const [mode,setMode] = useState(order.dueDate ? "date" : "delivery");
  const [dueDate,setDueDate] = useState(order.dueDate ?? "");
  return <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
    event.preventDefault();
    save(euroToCents(amount), mode === "date" ? dueDate : null);
  }}>
    <label className="min-w-0 space-y-1 text-xs"><span>Totale (€)</span><Input required min="0.01" step="0.01" type="number" value={amount} onChange={event => setAmount(event.target.value)} /></label>
    <label className="min-w-0 space-y-1 text-xs"><span>Scadenza pagamento</span>
      <ScrollableSelect value={mode} onValueChange={setMode}><option value="delivery">Alla consegna</option><option value="date">Data precisa</option></ScrollableSelect>
    </label>
    {mode === "date" && <label className="min-w-0 space-y-1 text-xs"><span>Data di scadenza</span><Input required type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} /></label>}
    <Button size="sm" disabled={disabled}>{euroToCents(amount) === order.originalCents ? "Accetta ordine" : "Invia nuovo prezzo"}</Button>
  </form>;
}

export function useFamilyKitOrders(family: boolean, enabled: boolean) {
  const { club, user, role } = useAuth();
  const path = family ? "/parent/kit-orders" : "/family-kit-orders";
  return useQuery({
    queryKey: [path, club?.id, user?.id, role],
    queryFn: () => familyApi<Order[]>(path),
    enabled,
    refetchInterval: 30_000,
  });
}

export function FamilyKitOrders({ view }: { view:"parent" | "secretary" | "warehouse" }) {
  const { club, user, role } = useAuth();
  const client = useQueryClient();
  const family = view === "parent";
  const canReview = view === "secretary" && role === "secretary";
  const canPrepare = view === "warehouse" && (role === "secretary" || role === "warehouse_keeper");
  const limit = view === "secretary" && !canReview;
  const path = family ? "/parent/kit-orders" : "/family-kit-orders";
  const scope = [path, club?.id, user?.id, role];
  const orders = useFamilyKitOrders(family, !limit);
  const searchParams = useSearch();
  useEffect(() => {
    if (!canReview || new URLSearchParams(searchParams).get("kitOrders") !== "1") return;
    document.getElementById("ordini-kit-famiglie")?.scrollIntoView?.({ block: "start" });
  }, [canReview, searchParams]);
  const catalog = useQuery({ queryKey:["family-kit-catalog",club?.id,user?.id], queryFn:() => familyApi<Item[]>("/parent/kit-catalog"), enabled:family });
  const [search,setSearch] = useState("");
  const [articleKey,setArticleKey] = useState("");
  const [itemId,setItemId] = useState("");
  const [quantity,setQuantity] = useState(1);
  const [requestKey,setRequestKey] = useState("");
  const [success,setSuccess] = useState("");
  const [requestOrderId, setRequestOrderId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const articles = new Map<string, Item[]>();
  for (const item of catalog.data ?? []) {
    const key = searchKey(item.name);
    const variants = articles.get(key);
    if (variants) variants.push(item);
    else articles.set(key, [item]);
  }
  const matches = (key: string, value: string) => searchKey(value).split(" ").every(word => key.includes(word));
  const filteredArticles = [...articles].filter(([key]) => matches(key, search));
  const variants = articles.get(articleKey) ?? [];
  const selected = variants.find(item => String(item.id) === itemId);
  const mutation = useMutation({
    mutationFn:({ id, data }: { id?:number; data:object }) => familyApi(id ? `${path}/${id}` : path, id ? "PATCH" : "POST", data),
    onMutate:() => setSuccess(""),
    onSuccess:async (_result, variables) => {
      if (!variables.id) { setRequestKey(""); setSearch(""); setArticleKey(""); setItemId(""); setQuantity(1); }
      setRequestOrderId(null);
      setReason("");
      setSuccess(variables.id ? "Ordine aggiornato." : "Ordine inviato. È in lavorazione.");
      await Promise.all([
        client.invalidateQueries({ queryKey:scope }),
        client.invalidateQueries({ queryKey:["/api/player-payments"] }),
        client.invalidateQueries({ queryKey:["/api/warehouse-items"] }),
        client.invalidateQueries({ queryKey:["/api/warehouse-kit-requests"] }),
      ]);
    },
  });
  const changeDraft = () => { setRequestKey(""); setSuccess(""); };
  if (limit) return null;
  return <section id={canReview ? "ordini-kit-famiglie" : undefined} className="scroll-mt-24 space-y-4 rounded-2xl border bg-card p-4">
    <h2 className="font-semibold">{family ? "Ordina un capo" : "Ordini Kit dalle famiglie"}</h2>
    {family && <form className="space-y-3" onSubmit={event => {
      event.preventDefault();
      if (!selected || mutation.isPending) return;
      const key = requestKey || crypto.randomUUID();
      setRequestKey(key);
      mutation.mutate({ data:{ itemId:selected.id, unitCents:selected.unitCents, quantity, requestKey:key } });
    }}>
      <label className="block space-y-1 text-sm">
        <span>Cerca articolo</span>
        <Input type="search" placeholder="Scrivi il nome del capo" disabled={mutation.isPending}
          value={search} onChange={event => {
            const value = event.target.value;
            setSearch(value);
            if (articleKey && !matches(articleKey, value)) { setArticleKey(""); setItemId(""); changeDraft(); }
          }} />
      </label>
      <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem]">
        <label className="min-w-0 space-y-1 text-sm"><span>Articolo</span>
          <ScrollableSelect className="w-full" disabled={mutation.isPending || !filteredArticles.length} value={articleKey}
            onValueChange={value => {
              const items = articles.get(value);
              setArticleKey(value);
              setItemId(items?.length === 1 ? String(items[0].id) : "");
              changeDraft();
            }}>
            <option value="">Scegli articolo</option>
            {filteredArticles.map(([key, items]) => <option key={key} value={key}>{items[0].name}</option>)}
          </ScrollableSelect>
        </label>
        <label className="min-w-0 space-y-1 text-sm"><span>Taglia</span>
          <ScrollableSelect className="w-full" disabled={mutation.isPending || !variants.length} value={itemId}
            onValueChange={value => { setItemId(value); changeDraft(); }}>
            <option value="">Scegli taglia</option>
            {variants.map(item => <option key={item.id} value={item.id}>
              {item.size || "Taglia unica"}{variants.some(other => other.id !== item.id && other.size === item.size) ? ` · ${item.code} · ${euroCents(item.unitCents)}` : ""}
            </option>)}
          </ScrollableSelect>
        </label>
        <label className="space-y-1 text-sm"><span>Quantità</span><Input type="number" min={1} max={100} step={1} required value={quantity} disabled={mutation.isPending} onChange={event => { setQuantity(Number(event.target.value)); changeDraft(); }} /></label>
      </div>
      <KitProductPhoto photo={(selected ?? variants[0])?.photo} name={(selected ?? variants[0])?.name ?? ""} className="size-24" />
      {selected && <p className="text-sm">{euroCents(selected.unitCents)} per capo · <strong>{euroCents(selected.unitCents * quantity)} totale</strong></p>}
      <Button disabled={!selected || !Number.isInteger(quantity) || quantity < 1 || quantity > 100 || mutation.isPending}>Invia ordine</Button>
      {catalog.isError && <p role="alert" className="text-sm text-destructive">Listino Kit non disponibile.</p>}
      {!!catalog.data?.length && !filteredArticles.length && <p role="status" className="text-sm text-muted-foreground">Nessun articolo corrisponde alla ricerca.</p>}
      {catalog.data?.length === 0 && <p className="text-sm text-muted-foreground">Nessun capo con prezzo disponibile nel listino.</p>}
    </form>}
    {success && <p role="status" className="text-sm text-primary">{success}</p>}
    {(orders.error || mutation.error) && <p role="alert" className="text-sm text-destructive">{(mutation.error ?? orders.error)?.message}</p>}
    {orders.data?.length === 0 && <p className="text-sm text-muted-foreground">Nessun ordine registrato.</p>}
    {!!orders.data?.length && <ul className="divide-y border-t">
      {(canReview ? [...orders.data].sort((a,b) => Number(b.changeStatus === "pending") - Number(a.changeStatus === "pending")) : orders.data).map(order => <li key={order.id} className="space-y-2 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3"><KitProductPhoto photo={order.photo} name={order.name} />
          <div className="min-w-0 break-words">
            <p className="font-medium">{order.name}{order.size && ` · ${order.size}`} · {order.quantity} pz</p>
            <p className="text-xs text-muted-foreground">{order.player}</p>
          </div>
          </div>
          <Badge variant="outline">{labels[order.state]}</Badge>
        </div>
        <p className="text-sm">{order.state === "requote" ? <>Prezzo ordinato {euroCents(order.originalCents)} · Nuovo totale <strong>{euroCents(order.proposedCents!)}</strong></> : euroCents(order.proposedCents ?? order.originalCents)}</p>
        {order.state !== "processing" && order.state !== "cancelled" && <p className="text-xs text-muted-foreground">{order.dueDate ? `Pagamento entro il ${shortDay(order.dueDate)}` : "Pagamento alla consegna"}</p>}
        {family && order.state === "requote" && <Button size="sm" disabled={mutation.isPending}
          onClick={() => mutation.mutate({id:order.id,data:{action:"confirm",amountCents:order.proposedCents,dueDate:order.dueDate}})}>Conferma nuovo totale</Button>}
        {order.changeStatus && order.state !== "cancelled" && <div className="space-y-2">
          <Badge variant={order.changeStatus === "pending" ? "secondary" : "outline"}>
            {order.changeKind === "return" ? "Reso" : "Annullamento"} · {order.changeStatus === "pending" ? "In attesa della Segreteria" : order.changeStatus === "approved" ? "Approvato" : "Respinto"}
          </Badge>
          {order.changeReason && <p className="break-words text-sm text-muted-foreground">{order.changeReason}</p>}
          {order.changeKind === "return" && order.changeStatus === "approved" && <p className="text-sm text-muted-foreground">
            La restituzione del capo e l’eventuale rimborso si concordano con la Segreteria.
          </p>}
          {canReview && order.changeStatus === "pending" && <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate({ id:order.id, data:{ action:"approve-request", requestKind:order.changeKind } })}>
              {order.changeKind === "return" ? "Accetta reso" : "Approva annullamento"}
            </Button>
            <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({ id:order.id, data:{ action:"reject-request", requestKind:order.changeKind } })}>Respingi richiesta</Button>
          </div>}
        </div>}
        {family && (order.state === "processing" || order.state === "requote") && <Button size="sm" variant="outline" disabled={mutation.isPending}
          onClick={() => {
            if (window.confirm("Vuoi annullare questo ordine Kit?")) mutation.mutate({ id:order.id, data:{ action:"cancel" } });
          }}>Annulla ordine</Button>}
        {family && (order.canRequestReturn || order.canRequestCancel) && (requestOrderId === order.id
          ? <form className="space-y-2" onSubmit={event => {
            event.preventDefault();
            mutation.mutate({ id:order.id, data:{ action:order.canRequestReturn ? "request-return" : "request-cancel", reason } });
          }}>
            <label className="block space-y-1 text-sm">
              <span>{order.canRequestReturn ? "Motivo del reso" : "Motivo dell’annullamento (facoltativo)"}</span>
              <Input value={reason} onChange={event => setReason(event.target.value)} maxLength={500} required={order.canRequestReturn} />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={mutation.isPending || (order.canRequestReturn && !reason.trim())}>Invia richiesta</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setRequestOrderId(null)}>Chiudi</Button>
            </div>
          </form>
          : <Button size="sm" variant="outline" disabled={mutation.isPending}
            onClick={() => { setReason(""); setRequestOrderId(order.id); }}>
            {order.canRequestReturn ? "Chiedi un reso" : "Chiedi l’annullamento"}
          </Button>)}
        {canReview && (order.state === "processing" || order.state === "requote") && <StaffReview key={`${order.state}-${order.proposedCents}-${order.dueDate}`} order={order} disabled={mutation.isPending}
          save={(amountCents,dueDate) => mutation.mutate({id:order.id,data:{action:"review",amountCents,dueDate}})} />}
        {view === "warehouse" && (order.state === "accepted" || order.state === "ready") && <p className="text-sm text-muted-foreground">
          {order.canRestore ? "Richiesta di magazzino da collegare." : order.canOrder ? "Ci sono pezzi da riordinare." : order.canReceive ? "In attesa di arrivo dal fornitore." : order.state === "ready" ? "Da consegnare al ritiro." : order.canPrepare ? "Articolo disponibile, da preparare per il ritiro." : "Verifica le righe della richiesta di magazzino."}
          {!canPrepare && " La Segreteria o il Magazziniere possono aggiornare lo stato."}
        </p>}
        {canPrepare && order.state !== "cancelled" && order.changeStatus !== "pending" && order.canRestore && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({id:order.id,data:{action:"restore"}})}>Collega al magazzino</Button>}
        {canPrepare && order.state !== "cancelled" && order.changeStatus !== "pending" && order.canOrder && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({id:order.id,data:{action:"ordered"}})}>Registra riordino al fornitore</Button>}
        {canPrepare && order.state !== "cancelled" && order.changeStatus !== "pending" && order.canReceive && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({id:order.id,data:{action:"arrived"}})}>Registra arrivo</Button>}
        {canPrepare && order.canPrepare && <Button size="sm" disabled={mutation.isPending}
          onClick={() => mutation.mutate({id:order.id,data:{action:order.state === "ready" ? "deliver" : "ready"}})}>
          {order.state === "ready" ? "Segna come consegnato" : "Pronto per il ritiro"}
        </Button>}
      </li>)}
    </ul>}
  </section>;
}
