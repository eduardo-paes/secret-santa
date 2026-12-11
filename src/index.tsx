import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, ClipboardList, Copy, Eye, Gift, Link2, LockKeyhole, MessageCircle, Plus, Share2, Shuffle, X } from "lucide-react";
import "./styles.css";

type Result = { drawName: string; giver: string; receiver: string };
type DrawLink = { name: string; url: string };
type Person = { id: number; name: string };
const MAX = 100;

async function requestSanta<T>(body: object): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  let response: Response;
  try {
    response = await fetch("/.netlify/functions/santa", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), cache: "no-store", signal: controller.signal,
    });
  } catch {
    throw new Error("Não foi possível conectar. Confira sua conexão e tente novamente.");
  } finally {
    window.clearTimeout(timeout);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "Serviço indisponível. Tente novamente.");
  return data as T;
}

const messageFor = (name: string, drawName: string, url: string) =>
  `Oi, ${name}! Abra seu link para descobrir quem você tirou em “${drawName}”:\n${url}`;
const resultToken = () => window.location.hash.startsWith("#result/") ? window.location.hash.slice(8) : null;
const errorText = (error: unknown) => error instanceof Error ? error.message : "Algo deu errado. Tente novamente.";

function ResultView({ token }: { token: string }) {
  const [result, setResult] = useState<Result>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const isLegacy = token.startsWith("result_");
  const malformed = !/^v1\.[A-Za-z0-9_-]+$/.test(token) || token.length > 4096;
  useEffect(() => { if (result) heading.current?.focus(); }, [result]);

  async function reveal() {
    if (loading) return;
    setLoading(true);
    setError("");
    try { setResult(await requestSanta<Result>({ action: "result", token })); }
    catch (e) { setError(errorText(e)); }
    finally { setLoading(false); }
  }

  return <section className="panel result-panel" aria-labelledby="result-title">
    <div className="result-seal"><Gift aria-hidden="true" /></div>
    {result ? <>
      <p className="eyebrow">{result.drawName}</p>
      <p className="result-greeting">Olá, <strong>{result.giver}</strong>. Você tirou:</p>
      <h1 id="result-title" className="result-name" tabIndex={-1} ref={heading}>{result.receiver}</h1>
      <p className="privacy"><LockKeyhole aria-hidden="true" /> Guarde a surpresa até a troca!</p>
      <button className="button secondary" onClick={() => setResult(undefined)}>Ocultar resultado</button>
    </> : <>
      <p className="eyebrow">Seu resultado individual</p>
      <h1 id="result-title">{isLegacy || malformed ? "Link indisponível" : "Quem será?"}</h1>
      <p className="muted">{isLegacy ? "Este link é da versão antiga. Peça um novo sorteio ao organizador." : malformed ? "O link está incompleto ou inválido. Peça ao organizador o link original." : "Abra quando estiver pronto para descobrir quem você tirou."}</p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {!isLegacy && !malformed && <button className="button primary" disabled={loading} onClick={reveal}><Eye aria-hidden="true" />{loading ? "Abrindo…" : "Revelar meu amigo oculto"}</button>}
    </>}
    <a className="back-link" href="/"><ArrowLeft aria-hidden="true" /> Criar meu próprio sorteio</a>
  </section>;
}

function ManualCopy({ value, onClose }: { value: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onClose={onClose} aria-labelledby="copy-heading" className="panel copy-dialog">
    <h2 id="copy-heading">Copiar manualmente</h2>
    <p>A cópia automática não está disponível neste navegador. Selecione e copie o texto abaixo.</p>
    <textarea aria-label="Texto para copiar" readOnly value={value} rows={5} onFocus={e => e.currentTarget.select()} />
    <button className="button secondary" onClick={() => ref.current?.close()}>Fechar</button>
  </dialog>;
}

function DrawApp() {
  const nextId = useRef(3);
  const autofocus = useRef<number | null>(null);
  const [people, setPeople] = useState<Person[]>([{id:0,name:""},{id:1,name:""},{id:2,name:""}]);
  const [drawName, setDrawName] = useState("");
  const [links, setLinks] = useState<DrawLink[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [copyValue, setCopyValue] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const pasteArea = useRef<HTMLTextAreaElement>(null);
  const errorNotice = useRef<HTMLParagraphElement>(null);
  const count = people.filter(p => p.name.trim()).length;
  const isShared = !!links;
  const canShare = typeof navigator.share === "function";

  useEffect(() => {
    document.body.classList.toggle("draw-complete", isShared);
    if (isShared) heading.current?.focus();
    return () => { document.body.classList.remove("draw-complete"); };
  }, [isShared]);
  useEffect(() => {
    if (autofocus.current !== null) {
      document.getElementById(`person-${autofocus.current}`)?.focus();
      autofocus.current = null;
    }
  }, [people]);
  useEffect(() => { if (pasteOpen) pasteArea.current?.focus(); }, [pasteOpen]);
  useEffect(() => { if (error) errorNotice.current?.focus(); }, [error]);

  function addPerson() {
    if (people.length >= MAX) return;
    const id = nextId.current++;
    autofocus.current = id;
    setPeople([...people, { id, name: "" }]);
  }

  function importNames() {
    setError("");
    if (!pasted.trim()) { setError("Cole pelo menos um nome, um por linha."); return; }
    const newNames = pasted.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const existing = people.filter(p => p.name.trim());
    if (newNames.some(n => n.length > 100)) { setError("Use até 100 caracteres por nome."); return; }
    if (existing.length + newNames.length > MAX) { setError("O limite é de 100 participantes."); return; }
    const added = newNames.map(name => ({ id: nextId.current++, name }));
    while (existing.length + added.length < 3) added.push({ id: nextId.current++, name: "" });
    setPeople([...existing, ...added]);
    setNotice(`${newNames.length} ${newNames.length === 1 ? "nome adicionado" : "nomes adicionados"}.`);
    setPasted("");
    setPasteOpen(false);
    autofocus.current = added[0].id;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError("");
    setNotice("");
    const participants = people.map(p => p.name.trim()).filter(Boolean);
    if (!drawName.trim()) { setError("Digite um nome para o sorteio."); return; }
    if (participants.length < 3) { setError("Adicione pelo menos três participantes."); return; }
    if (new Set(participants.map(name => name.normalize("NFC").toLocaleLowerCase("pt-BR"))).size !== participants.length) {
      setError("Há nomes repetidos. Inclua um sobrenome ou apelido para diferenciá-los.");
      return;
    }
    setLoading(true);
    try {
      const response = await requestSanta<{ links: { name: string; token: string }[] }>({
        action: "draw", drawName: drawName.trim(), participants,
      });
      setLinks(response.links.map(({ name, token }) => ({ name, url: new URL(`/#result/${token}`, window.location.origin).href })));
    } catch (e) { setError(errorText(e)); }
    finally { setLoading(false); }
  }

  async function copy(value: string, id: string, description: string) {
    try { await navigator.clipboard.writeText(value); setCopied(id); setNotice(description); }
    catch { setCopyValue(value); }
  }

  async function share({ name, url }: DrawLink) {
    try { await navigator.share({ text: `Oi, ${name}! Descubra quem você tirou em “${drawName.trim()}”.`, url }); }
    catch (e) { if (!(e instanceof Error && e.name === "AbortError")) await copy(url, name, `Link de ${name} copiado.`); }
  }

  function reset() {
    if (!window.confirm("Começar outro sorteio? Salve os links atuais antes de sair desta tela.")) return;
    setLinks(undefined);
    setPeople([{id:nextId.current++,name:""},{id:nextId.current++,name:""},{id:nextId.current++,name:""}]);
    setDrawName("");
    setNotice("");
    setCopied("");
    requestAnimationFrame(() => document.getElementById("draw-name")?.focus());
  }

  if (links) return <section className="panel links-panel" aria-labelledby="links-title">
    <div className="links-hero"><div className="result-seal"><Check aria-hidden="true" /></div>
      <p className="eyebrow">{drawName}</p>
      <h1 id="links-title" tabIndex={-1} ref={heading}>Sorteio pronto!</h1>
      <p className="muted">Envie um link para cada pessoa, em mensagem privada.</p>
    </div>
    <div className="summary-bar"><p><strong>{links.length} links</strong><br /><small>Salve antes de sair desta tela.</small></p>
      <button className="button secondary" onClick={() => copy(links.map(({name,url}) => `${name}: ${url}`).join("\n"), "all-links", "Todos os links foram copiados. Guarde a lista só para você.")}><ClipboardList aria-hidden="true" />{copied === "all-links" ? "Lista copiada" : "Copiar todos"}</button>
    </div>
    <ul className="link-list">{links.map(item => <li key={item.url} className="link-row">
      <span className="avatar" aria-hidden="true">{[...item.name][0]?.toLocaleUpperCase("pt-BR")}</span>
      <strong className="person-name">{item.name}</strong>
      <div className="link-actions">
        <a className="button whatsapp" href={`https://wa.me/?text=${encodeURIComponent(messageFor(item.name, drawName.trim(), item.url))}`} target="_blank" rel="noopener noreferrer" aria-label={`Enviar link de ${item.name} pelo WhatsApp`}><MessageCircle aria-hidden="true" /> WhatsApp</a>
        <button className="button icon-button secondary" aria-label={`Copiar link de ${item.name}`} title="Copiar link" onClick={() => copy(item.url, item.url, `Link de ${item.name} copiado.`)}>{copied === item.url ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}</button>
        {canShare && <button className="button icon-button secondary" aria-label={`Compartilhar link de ${item.name}`} title="Compartilhar link" onClick={() => share(item)}><Share2 aria-hidden="true" /></button>}
      </div>
    </li>)}</ul>
    <p className="privacy"><LockKeyhole aria-hidden="true" /> Qualquer pessoa com acesso a um link pode abrir aquele resultado.</p>
    <p className={notice ? "toast" : "sr-only"} role="status">{notice}</p>
    <button className="button text-button" onClick={reset}><Plus aria-hidden="true" /> Criar outro sorteio</button>
    {copyValue && <ManualCopy value={copyValue} onClose={() => setCopyValue("")} />}
  </section>;

  return <section className="panel draw-panel" aria-labelledby="draw-heading">
    <div className="panel-heading">
      <span className="form-icon"><Gift aria-hidden="true" /></span>
      <div><h2 id="draw-heading">Monte seu sorteio</h2><p>Nomeie o grupo e adicione os participantes.</p></div>
    </div>
    <form onSubmit={submit} noValidate aria-busy={loading}>
      <fieldset disabled={loading}>
        <label htmlFor="draw-name">Nome do sorteio</label>
        <input id="draw-name" value={drawName} maxLength={120} placeholder="Ex.: Natal da família" onChange={e => { setDrawName(e.target.value); setError(""); }} autoComplete="off" required />
        <div className="participants-head"><h3>Participantes</h3><span className={count >= 3 ? "count ready" : "count"} aria-live="polite">{count >= 3 ? `${count} no sorteio` : `${count} de 3 (mínimo)`}</span></div>
        <div className="participant-list">{people.map((p, i) => <div className={people.length > 3 ? "participant-row removable" : "participant-row"} key={p.id}>
          <label htmlFor={`person-${p.id}`} className="sr-only">Participante {i+1}</label>
          <span className="person-index" aria-hidden="true">{String(i+1).padStart(2, "0")}</span>
          <input id={`person-${p.id}`} value={p.name} maxLength={100} autoComplete="off" placeholder={`Nome da pessoa ${i+1}`}
            onChange={e => { setPeople(people.map(row => row.id === p.id ? { ...row, name: e.target.value } : row)); setError(""); }}
            onKeyDown={e => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (people[i+1]) document.getElementById(`person-${people[i+1].id}`)?.focus();
              else if (p.name.trim()) addPerson();
            }} />
          {people.length > 3 && <button type="button" className="button icon-button remove" aria-label={`Remover participante ${i+1}`} onClick={() => {
            autofocus.current = (people[i-1] ?? people[i+1]).id;
            setPeople(people.filter(row => row.id !== p.id));
            setError("");
          }}><X aria-hidden="true" /></button>}
        </div>)}</div>
        <div className="participant-actions">
          <button type="button" className="button secondary" disabled={people.length >= MAX} onClick={addPerson}><Plus aria-hidden="true" /> Adicionar pessoa</button>
          <button type="button" className="button text-button" aria-expanded={pasteOpen} aria-controls="paste-names" onClick={() => setPasteOpen(!pasteOpen)}><ClipboardList aria-hidden="true" /> Colar lista</button>
        </div>
        <div id="paste-names" className="paste-box" hidden={!pasteOpen}>
          <label htmlFor="paste-list">Um nome por linha</label>
          <textarea ref={pasteArea} id="paste-list" value={pasted} rows={4} maxLength={12000} placeholder={"Ana\nBruno\nCamila"} onChange={e => setPasted(e.target.value)} />
          <button type="button" className="button secondary" onClick={importNames}>Adicionar nomes <ArrowRight aria-hidden="true" /></button>
        </div>
      </fieldset>
      {error && <p className="notice error" role="alert" tabIndex={-1} ref={errorNotice}>{error}</p>}
      <p className="sr-only" role="status">{notice}</p>
      <button type="submit" className="button primary draw-action" disabled={loading}><Shuffle aria-hidden="true" />{loading ? "Sorteando…" : "Sortear nomes"}</button>
      <p className="privacy"><Link2 aria-hidden="true" /> Cada pessoa recebe seu próprio link.</p>
    </form>
  </section>;
}

export default function SecretSanta() {
  const [token, setToken] = useState(resultToken);
  useEffect(() => {
    const syncHash = () => setToken(resultToken());
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);
  useEffect(() => { document.body.classList.toggle("result-mode", token !== null); }, [token]);
  return token !== null ? <ResultView token={token} key={token} /> : <DrawApp />;
}
