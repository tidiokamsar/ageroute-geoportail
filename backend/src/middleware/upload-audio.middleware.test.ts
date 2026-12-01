import { afterAll, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * L'intergiciel de la note vocale (lot G2, contrat 8.2), AVEC le vrai multer et un vrai disque (repertoire jetable) :
 *   - n'accepte que l'audio, sur le TYPE annonce (`;codecs=` ignore), et refuse le reste en 415 typee sans rien laisser sur le disque ;
 *   - fixe l'extension d'apres le type, jamais d'apres le nom envoye ;
 *   - refuse au-dela de 5 Mo en 413 typee, sans fichier residuel.
 */
const dossier = vi.hoisted(() => ({ chemin: "" }));
vi.mock("./upload-photo.middleware", async () => {
  const { mkdtempSync: creer } = await import("node:fs");
  const { tmpdir: tmp } = await import("node:os");
  const { join: joindre } = await import("node:path");
  dossier.chemin = creer(joindre(tmp(), "g2-audio-"));
  return { PHOTOS_UPLOAD_DIR: dossier.chemin };
});

import { uploadAudio, typeAudioNu, AUDIO_TAILLE_MAX_OCTETS, EXTENSIONS_AUDIO } from "./upload-audio.middleware";

const app = express();
app.post("/audio", uploadAudio, (req, res) => res.status(201).json({ fichier: req.file?.filename ?? null, type: req.file?.mimetype ?? null }));

afterAll(() => { rmSync(dossier.chemin, { recursive: true, force: true }); });

const fichiers = () => readdirSync(dossier.chemin);

describe("uploadAudio", () => {
  it("accepte audio/webm;codecs=opus et nomme le fichier .weba, quel que soit le nom envoye", async () => {
    const r = await request(app).post("/audio").attach("audio", Buffer.from("webm"), { filename: "../../evil.exe", contentType: "audio/webm;codecs=opus" });
    expect(r.status).toBe(201);
    expect(r.body.fichier).toMatch(/^[0-9a-f-]{36}\.weba$/);
  });

  it.each(Object.entries(EXTENSIONS_AUDIO))("%s donne l'extension %s", async (type, ext) => {
    const r = await request(app).post("/audio").attach("audio", Buffer.from("x"), { filename: "note", contentType: type });
    expect(r.status).toBe(201);
    expect(r.body.fichier.endsWith(ext)).toBe(true);
  });

  it("refuse une image (415 FORMAT_AUDIO_REFUSE) sans rien ecrire", async () => {
    const avant = fichiers().length;
    const r = await request(app).post("/audio").attach("audio", Buffer.from("jpg"), { filename: "note.weba", contentType: "image/jpeg" });
    expect(r.status).toBe(415);
    expect(r.body.code).toBe("FORMAT_AUDIO_REFUSE");
    expect(fichiers().length).toBe(avant);
  });

  it("refuse au-dela de 5 Mo (413 AUDIO_TROP_GROS) sans fichier residuel", async () => {
    const avant = fichiers().length;
    const r = await request(app).post("/audio").attach("audio", Buffer.alloc(AUDIO_TAILLE_MAX_OCTETS + 1, 1), { filename: "longue.weba", contentType: "audio/webm" });
    expect(r.status).toBe(413);
    expect(r.body.code).toBe("AUDIO_TROP_GROS");
    expect(fichiers().length).toBe(avant);
  });

  it("un champ inattendu : 400 AUDIO_MANQUANT", async () => {
    const r = await request(app).post("/audio").attach("photo", Buffer.from("x"), { filename: "n.weba", contentType: "audio/webm" });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("AUDIO_MANQUANT");
  });

  it("typeAudioNu retire les parametres et met en minuscules", () => {
    expect(typeAudioNu("Audio/MP4; codecs=mp4a.40.2")).toBe("audio/mp4");
    expect(typeAudioNu(undefined)).toBe("");
  });
});

// mkdtempSync, tmpdir et join servent au mock (importes dynamiquement) ; references pour l'analyse statique.
void mkdtempSync; void tmpdir; void join;
