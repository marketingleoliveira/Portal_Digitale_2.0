import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Image, Images, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

type Art = { id: string; name: string; mime: string; size: number };
const MAX_FILES = 10;
const MAX_BYTES = 75 * 1024 * 1024;
const marketing = '/api/scheduled-files/marketing/uploads';

function localMarketingDate() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

async function fetchArtwork(token: string, date: string, art: Art, signal: AbortSignal) {
  const response = await fetch(marketing + '/' + encodeURIComponent(art.id) + '/art?' + new URLSearchParams({ date, mime: art.mime, size: String(art.size) }), {
    headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal
  });
  if (!response.ok) throw new Error('Não foi possível carregar ' + art.name + '.');
  const blob = await response.blob();
  if (blob.size !== art.size || blob.type !== art.mime) throw new Error('O arquivo ' + art.name + ' está diferente do original. Busque novamente.');
  return blob;
}

function Thumbnail({ art, token, date }: { art: Art; token: string; date: string }) {
  const [url, setUrl] = useState('');
  const [visible, setVisible] = useState(false);
  const target = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (visible || !target.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        setVisible(true);
      }
    }, { rootMargin: '0px 32px' });
    observer.observe(target.current);
    return () => observer.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let objectUrl = '';
    fetchArtwork(token, date, art, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {});
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [art, token, date, visible]);
  return <span ref={target} className="flex h-full w-full items-center justify-center">
    {url ? <img src={url} alt="" className="h-full w-full object-contain" draggable={false} />
      : <Image aria-hidden="true" className="h-6 w-6 text-muted-foreground" />}
  </span>;
}

export default function MarketingArtworkPicker({ token, disabled, onAdd }: {
  token: string; disabled?: boolean; onAdd: (files: File[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(localMarketingDate);
  const [result, setResult] = useState<{ date: string; catalogPage: number; arts: Art[]; total: number } | null>(null);
  const [selection, setSelection] = useState<Art[]>([]);
  const [catalogPage, setCatalogPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const rail = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ left: false, right: false });

  useEffect(() => {
    if (!open || !token || !date) return;
    const controller = new AbortController();
    setBusy(true);
    setCatalogError('');
    fetch(marketing + '?' + new URLSearchParams({ date, page: String(catalogPage) }), {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: controller.signal
    }).then(async response => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error?.message || 'Não foi possível consultar o Portal Marketing.');
      const chunk = Array.isArray(payload.data) ? payload.data as Art[] : [];
      const total = Number(payload.total) || 0;
      if (chunk.length === 0 && (catalogPage - 1) * 6 < total) throw new Error('Não foi possível carregar as próximas artes.');
      if (!controller.signal.aborted) setResult(previous => {
        const existing = catalogPage > 1 && previous?.date === date ? previous.arts : [];
        return { date, catalogPage, arts: [...new Map([...existing, ...chunk].map(art => [art.id, art])).values()], total };
      });
    }).catch(e => {
      if (!controller.signal.aborted) setCatalogError(e.message || 'Não foi possível consultar o Portal Marketing.');
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [open, token, date, catalogPage, retry]);

  const toggle = (art: Art) => {
    setError('');
    if (selection.some(item => item.id === art.id)) {
      setSelection(selection.filter(item => item.id !== art.id));
    } else if (selection.length >= MAX_FILES || selection.reduce((n, item) => n + item.size, art.size) > MAX_BYTES) {
      setError('Selecione até 10 artes, somando no máximo 75 MB.');
    } else {
      setSelection([...selection, art]);
    }
  };

  const attach = async () => {
    if (!result || result.date !== date || !selection.length || adding) return;
    setAdding(true);
    setError('');
    try {
      const files: File[] = [];
      for (const art of selection) {
        const blob = await fetchArtwork(token, result.date, art, AbortSignal.timeout(45000));
        files.push(new File([blob], art.name, { type: art.mime }));
      }
      onAdd(files);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível adicionar as artes.');
    } finally {
      setAdding(false);
    }
  };

  const current = result?.date === date ? result : null;
  const shown = current?.arts ?? [];
  const more = current ? current.catalogPage * 6 < current.total : false;
  const loading = Boolean(date && !current && !catalogError);
  const measureScroll = () => {
    const el = rail.current;
    if (!el) return;
    const right = el.scrollWidth - el.clientWidth - el.scrollLeft;
    const left = el.scrollLeft > 2;
    setScroll(previous => previous.left === left && previous.right === (right > 2)
      ? previous : { left, right: right > 2 });
    if (right <= el.clientWidth / 2 && more && current && !busy && !catalogError) {
      setCatalogPage(value => value === current.catalogPage ? value + 1 : value);
    }
  };
  useEffect(() => {
    if (!open || !shown.length || !rail.current) return;
    const el = rail.current;
    measureScroll();
    const observer = new ResizeObserver(measureScroll);
    observer.observe(el);
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const right = el.scrollWidth - el.clientWidth - el.scrollLeft;
      if (event.deltaY > 0 ? right <= 2 : el.scrollLeft <= 2) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener('wheel', wheel);
    };
  }, [open, current, shown.length, busy, catalogError]);
  const shiftRail = (direction: number) => {
    const el = rail.current;
    if (!el) return;
    el.scrollBy({ left: direction * (el.clientWidth + 8), behavior: 'smooth' });
  };
  return (
    <Dialog open={open} onOpenChange={value => {
      if (adding) return;
      if (value) {
        setResult(null);
        setSelection([]);
        setError('');
        setCatalogError('');
        setCatalogPage(1);
        setScroll({ left: false, right: false });
      }
      setOpen(value);
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled || !token} className="w-full justify-start">
          <Images aria-hidden="true" className="mr-2 h-4 w-4" /> Buscar no Portal Marketing
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[670px] overflow-y-auto p-4 sm:p-6">
        <DialogHeader className="pr-7">
          <DialogTitle>Buscar no Portal Marketing</DialogTitle>
          <DialogDescription>Escolha as artes para adicionar ao envio.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="space-y-1">
              <Label htmlFor="marketing-artwork-date" className="flex items-center gap-1.5"><CalendarDays aria-hidden="true" className="h-4 w-4" /> Data de upload</Label>
              <Input id="marketing-artwork-date" className="w-auto" type="date" disabled={adding} value={date}
                onChange={event => { setResult(null); setSelection([]); setError(''); setCatalogError(''); setBusy(false); setCatalogPage(1); setScroll({ left: false, right: false }); setDate(event.target.value); }} />
            </div>
            {current && <span className="text-xs text-muted-foreground">{current.total} {current.total === 1 ? 'arte encontrada' : 'artes encontradas'}</span>}
          </div>
          {loading && <p role="status" className="flex items-center gap-2 rounded-md border p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Buscando artes…</p>}
          {!loading && !catalogError && !shown.length && <p className="flex items-center gap-2 rounded-md border border-dashed p-4 text-sm text-muted-foreground"><Search aria-hidden="true" className="h-4 w-4" /> {date ? 'Nenhuma arte encontrada nessa data.' : 'Selecione uma data para buscar.'}</p>}
          {error && <p role="alert" className="rounded-md border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
          {catalogError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 p-3 text-sm text-destructive">
            <span>{catalogError}</span><Button type="button" variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>Tentar novamente</Button>
          </div>}
          {!!shown.length && <div ref={rail} key={date} onScroll={measureScroll} tabIndex={0} aria-label="Artes do Portal Marketing, rolagem horizontal"
            className="grid w-full min-w-0 grid-flow-col auto-cols-[calc((100%_-_1rem)/3)] gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {shown.map(art => {
              const index = selection.findIndex(item => item.id === art.id);
              return <button type="button" key={date + '/' + art.id} disabled={adding} onClick={() => toggle(art)}
                aria-label={art.name} aria-pressed={index >= 0}
                className={'relative min-w-0 overflow-hidden rounded-lg border bg-card text-left transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' + (index >= 0 ? 'border-primary ring-1 ring-primary' : 'border-border')}>
                <div className="flex h-[110px] items-center justify-center overflow-hidden bg-muted/60 sm:h-[140px]"><Thumbnail art={art} token={token} date={date} /></div>
                {index >= 0 && <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-full bg-primary px-1.5 py-1 text-xs text-primary-foreground"><Check aria-hidden="true" className="h-3 w-3" />{index + 1}</span>}
                <div className="px-2.5 py-2"><p title={art.name} className="truncate text-xs font-medium sm:text-sm">{art.name}</p><p className="text-[11px] text-muted-foreground">{(art.size / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} MB</p></div>
              </button>;
            })}
          </div>}
          {(scroll.left || scroll.right || more) && <div className="flex items-center justify-end gap-1">
            {busy && <Loader2 role="status" aria-label="Carregando mais artes" className="mr-2 h-4 w-4 animate-spin text-muted-foreground" />}
            <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label="Rolar para a esquerda" disabled={!scroll.left} onClick={() => shiftRail(-1)}><ChevronLeft aria-hidden="true" className="h-4 w-4" /></Button>
            <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label="Rolar para a direita" disabled={!scroll.right} onClick={() => shiftRail(1)}><ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
          </div>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span aria-live="polite" className="text-xs text-muted-foreground">{selection.length} {selection.length === 1 ? 'selecionada' : 'selecionadas'}</span>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" disabled={adding} onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="button" disabled={!selection.length || loading || adding || !current} onClick={() => void attach()}>
              {adding ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Adicionando…</> : 'Adicionar ao envio'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
