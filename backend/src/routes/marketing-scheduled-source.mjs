import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { readFile, rm } from "node:fs/promises";
import crypto from "node:crypto";

const source = "https://marketing.digitaletextil.com.br/api/boot/v1";
const types = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };
const limit = 20 * 1024 * 1024;
const idOK = id => /^[1-9]\d{0,15}$/.test(id);
const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
const dateOK = date => typeof date === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;

function imageMatches(buffer, mime) {
  if (mime === "image/jpeg") return buffer.length >= 3 && buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (mime === "image/png") return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === "image/gif") return ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString("ascii"));
  return mime === "image/webp" && buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
}

async function writeImage(r, file) {
  const { mimetype: mime, size, path } = file;
  const servedMime = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if ((servedMime !== mime && servedMime !== "application/octet-stream") || !r.body) {
    await r.body?.cancel();
    throw invalid("O tipo da arte retornada não confere.", 502);
  }
  let count = 0;
  let prefix = Buffer.alloc(0);
  await pipeline(r.body, new Transform({
    transform(chunk, _encoding, cb) {
      count += chunk.length;
      if (count > size) return cb(invalid("O tamanho da arte não confere.", 502));
      if (prefix.length < 12) prefix = Buffer.concat([prefix, chunk.subarray(0, 12 - prefix.length)]);
      if (prefix.length === 12 && count - chunk.length < 12 && !imageMatches(prefix, mime)) {
        return cb(invalid("O conteúdo da arte não corresponde ao tipo informado.", 502));
      }
      cb(null, chunk);
    },
    flush(cb) {
      if (count !== size) return cb(invalid("O tamanho da arte não confere.", 502));
      if (!imageMatches(prefix, mime)) return cb(invalid("O conteúdo da arte não corresponde ao tipo informado.", 502));
      cb();
    }
  }), createWriteStream(path, { flags: "wx", mode: 0o600 }));
}

export function marketingSource({ fetcher = fetch, token = process.env.PORTAL_MARKETING_READ_TOKEN } = {}) {
  async function get(relative) {
    const key = token ?? await readFile("/etc/portal-marketing/boot-api-key", "utf8").then(v => v.trim()).catch(() => "");
    if (!key) throw invalid("Integração com o Marketing não configurada.", 503);
    try {
      const r = await fetcher(source + relative, {
        headers: { Authorization: "Bearer " + key },
        redirect: "error",
        signal: AbortSignal.timeout(15000)
      });
      if (!r.ok) {
        await r.body?.cancel();
        throw new Error();
      }
      return r;
    } catch {
      throw invalid("Não foi possível consultar o Portal Marketing.", 502);
    }
  }

  async function readCatalog(relative) {
    const r = await get(relative);
    const bytes = [];
    let total = 0;
    for await (const chunk of r.body) {
      total += chunk.length;
      if (total > 1024 * 1024) throw invalid("Resposta do Marketing acima do limite.", 502);
      bytes.push(chunk);
    }
    let result;
    try { result = JSON.parse(Buffer.concat(bytes)); } catch {}
    if (!Array.isArray(result?.files)) throw invalid("Resposta inválida do Marketing.", 502);
    return result;
  }

  async function uploads(date, page = 1) {
    if (!dateOK(date)) throw invalid("Informe uma data de upload válida.");
    page = Number(page);
    if (!Number.isSafeInteger(page) || page < 1 || page > 357913942) throw invalid("Página inválida.");
    const result = await readCatalog("/uploads?" + new URLSearchParams({ date, page: String(page) }));
    if (!Number.isSafeInteger(result.total) || result.total < 0 || result.page !== page ||
        result.page_size !== 6 || result.files.length > 6) throw invalid("Resposta inválida do Marketing.", 502);
    const files = result.files.map(row => ({
      id: String(row?.id ?? ""), mime: String(row?.mime ?? ""), size: Number(row?.size),
      name: String(row?.name ?? "").replace(/[\\/\u0000-\u001f]/g,"_").trim().slice(0, 200)
    }));
    if (files.some(f => !idOK(f.id) || !Object.hasOwn(types, f.mime) || !Number.isSafeInteger(f.size) || f.size < 1 || f.size > limit || !f.name)) {
      throw invalid("Resposta inválida do Marketing.", 502);
    }
    return { data: files, total: result.total, page, page_size: 6 };
  }

  async function stageUpload(date, id, dir, expectedSize, expectedMime) {
    if (!dateOK(date) || !idOK(id)) throw invalid("Arte ou data de upload inválida.");
    const size = Number(expectedSize);
    const mime = String(expectedMime ?? "");
    if (!Number.isSafeInteger(size) || size < 1 || size > limit || !Object.hasOwn(types, mime)) throw invalid("Identificação da arte inválida.");
    const r = await get("/uploads/" + id + "/download?" + new URLSearchParams({ date }));
    const file = { filename: crypto.randomUUID() + types[mime], mimetype: mime, size };
    file.path = dir + "/" + file.filename;
    try {
      await writeImage(r, file);
      return file;
    } catch (error) {
      await rm(file.path, { force: true }).catch(() => {});
      throw error;
    }
  }

  async function list(date) {
    if (!dateOK(date)) throw invalid("Informe uma data válida do Marketing.");
    const r = await get("/files?channel=instagram&date=" + date);
    const bytes = [];
    let total = 0;
    for await (const chunk of r.body) {
      total += chunk.length;
      if (total > 1024 * 1024) throw invalid("Resposta do Marketing acima do limite.", 502);
      bytes.push(chunk);
    }
    let files;
    try { ({ files } = JSON.parse(Buffer.concat(bytes))); } catch {}
    if (!Array.isArray(files)) throw invalid("Resposta inválida do Marketing.", 502);
    const approved = new Map();
    for (const row of files) {
      if (!row || row.brand !== "digitale" || row.channel_slug !== "instagram" || row.publication_date !== date) continue;
      const id = String(row.id);
      const mime = String(row.mime);
      const size = Number(row.size);
      const name = String(row.original_name || row.name || "").replace(/[\\/\u0000-\u001f]/g, "_").trim().slice(0, 200);
      if (!idOK(id) || !Object.hasOwn(types, mime) || !Number.isSafeInteger(size) || size <= 0 || size > limit || !name) continue;
      approved.set(id, { id, name, mime, size, category: String(row.category || ""), subcategory: String(row.subcategory || "") });
    }
    return [...approved.values()].slice(0, 150);
  }

  async function stage(date, ids, dir) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 10 ||
        ids.some(id => typeof id !== "string" || !idOK(id)) || new Set(ids).size !== ids.length) {
      throw invalid("Selecione de 1 a 10 artes diferentes.");
    }
    const day = new Map((await list(date)).map(file => [file.id, file]));
    if (ids.some(id => !day.has(id))) throw invalid("Uma arte não está disponível nessa data.", 409);
    if (ids.reduce((sum, id) => sum + day.get(id).size, 0) > 75 * 1024 * 1024) throw invalid("As artes selecionadas excedem 75 MB.");
    const staged = [];
    try {
      for (const id of ids) {
        const row = day.get(id);
        const r = await get("/files/" + id + "/download");
        const mime = row.mime;
        const filename = crypto.randomUUID() + types[mime];
        const path = dir + "/" + filename;
        const originalname = row.name.replace(/\.[a-z0-9]{2,5}$/i, "") + types[mime];
        const item = { filename, path, originalname, mimetype: mime, size: row.size, marketingId: id };
        staged.push(item);
        await writeImage(r, item);
      }
      return staged;
    } catch (error) {
      await Promise.all(staged.map(f => rm(f.path, { force: true }).catch(() => {})));
      throw error;
    }
  }
  return { list, stage, uploads, stageUpload };
}

export function marketingScheduleId(id, scheduledAt) {
  const h = crypto.createHash("sha256").update("marketing-instagram:" + id + ":" + scheduledAt).digest("hex");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-8" + h.slice(13, 16) +
    "-8" + h.slice(17, 20) + "-" + h.slice(20, 32);
}

