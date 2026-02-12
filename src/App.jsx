import { useEffect, useMemo, useState } from "react";
import { storage } from "./firebase";
import {
  ref,
  uploadBytes,
  getDownloadURL,
  listAll,
  getMetadata,
  updateMetadata,
} from "firebase/storage";

import { hashFile } from "./hash";
import { connectWallet, writeHashMemo, readHashMemo } from "./solana";

const boxStyle = {
  marginTop: 12,
  whiteSpace: "pre-wrap",
  background: "#000",
  color: "#fff",
  padding: 12,
  borderRadius: 8,
};

export default function App() {
  const [fileA, setFileA] = useState(null);
  const [fileB, setFileB] = useState(null);
  const [compareResult, setCompareResult] = useState("");

  const [status, setStatus] = useState("");

  // "baza" iz Storage-a
  const [items, setItems] = useState([]); // { fullPath, name, url, meta }
  const [selectedPath, setSelectedPath] = useState("");

  const selectedItem = useMemo(
    () => items.find((x) => x.fullPath === selectedPath) || null,
    [items, selectedPath]
  );

  async function refreshList() {
    setStatus("");
    try {
      setStatus("Učitavam listu videa iz Storage-a...");
      const root = ref(storage, "videos");
      const res = await listAll(root);

      const mapped = await Promise.all(
        res.items.map(async (it) => {
          const [url, meta] = await Promise.all([
            getDownloadURL(it),
            getMetadata(it),
          ]);

          return {
            fullPath: it.fullPath,
            name: it.name,
            url,
            meta,
          };
        })
      );

      // najnovije gore (grubo: po imenu ako koristiš videoId s timestampom)
      mapped.sort((a, b) => (a.name < b.name ? 1 : -1));

      setItems(mapped);
      if (!selectedPath && mapped[0]?.fullPath) setSelectedPath(mapped[0].fullPath);

      setStatus("");
    } catch (e) {
      console.error(e);
      setStatus("Greška pri listanju Storage-a. Provjeri Storage rules i putanju 'videos/'.");
    }
  }

  useEffect(() => {
    refreshList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function compareTwoHashes() {
    setCompareResult("");
    if (!fileA || !fileB) {
      setCompareResult("Odaberi oba videa (A i B).");
      return;
    }
    try {
      setCompareResult("Računam hash A...");
      const hashA = await hashFile(fileA);

      setCompareResult("Računam hash B...");
      const hashB = await hashFile(fileB);

      if (hashA === hashB) {
        setCompareResult(`Hash je ISTI ✅\nA: ${hashA}\nB: ${hashB}`);
      } else {
        setCompareResult(`Hash je RAZLIČIT ✅\nA: ${hashA}\nB: ${hashB}`);
      }
    } catch (e) {
      console.error(e);
      setCompareResult("Greška pri usporedbi hashova.");
    }
  }

  async function uploadOne(file, label = "video") {
    if (!file) throw new Error(`Nema datoteke za ${label}.`);

    setStatus(`(${label}) Računam hash...`);
    const sha256 = await hashFile(file);

    setStatus(`(${label}) Spajam Phantom...`);
    await connectWallet();

    const videoId = `${Date.now()}-${file.name}`;

    setStatus(`(${label}) Upisujem hash ON-CHAIN (Memo)...`);
    const txSig = await writeHashMemo({ videoId, sha256 });

    setStatus(`(${label}) Upload u Firebase Storage...`);
    const storageRef = ref(storage, `videos/${videoId}`);

    // Upload
    await uploadBytes(storageRef, file);

    // Spremi metapodatke (ključ za "Provjeri integritet")
    setStatus(`(${label}) Spremam metapodatke u Storage metadata...`);
    await updateMetadata(storageRef, {
      customMetadata: {
        txSig,
        sha256,
        originalName: file.name,
      },
    });

    const url = await getDownloadURL(storageRef);
    return { videoId, sha256, txSig, url };
  }

  async function uploadA() {
    setStatus("");
    try {
      await uploadOne(fileA, "A");
      setStatus("Upload A gotov ✅");
      await refreshList();
    } catch (e) {
      console.error(e);
      setStatus("Greška pri uploadu A.");
    }
  }

  async function uploadB() {
    setStatus("");
    try {
      await uploadOne(fileB, "B");
      setStatus("Upload B gotov ✅");
      await refreshList();
    } catch (e) {
      console.error(e);
      setStatus("Greška pri uploadu B.");
    }
  }

  async function uploadBoth() {
    setStatus("");
    try {
      if (!fileA || !fileB) {
        setStatus("Odaberi oba videa (A i B) prije upload-a.");
        return;
      }
      await uploadOne(fileA, "A");
      await uploadOne(fileB, "B");
      setStatus("Upload oba gotov ✅");
      await refreshList();
    } catch (e) {
      console.error(e);
      setStatus("Greška pri uploadu oba.");
    }
  }

  async function verifySelectedVideo() {
    setStatus("");
    if (!selectedItem) {
      setStatus("Nema odabranog videa.");
      return;
    }

    try {
      const txSig = selectedItem.meta?.customMetadata?.txSig;
      if (!txSig) {
        setStatus(
          "Ovaj video nema spremljen txSig u Storage metadata.\n" +
            "Zaključak: ne možeš napraviti provjeru integriteta za stare upload-e.\n" +
            "Rješenje: re-upload videa kroz ovu aplikaciju ili koristi bazu (Firestore) za mapiranje."
        );
        return;
      }

      setStatus("Skidam video iz Storage URL-a...");
      const res = await fetch(selectedItem.url);
      if (!res.ok) throw new Error("Ne mogu dohvatiti video s URL-a.");
      const blob = await res.blob();

      const originalName = selectedItem.meta?.customMetadata?.originalName || selectedItem.name;
      const file = new File([blob], originalName, { type: blob.type });

      setStatus("Računam hash trenutno preuzetog videa...");
      const localHash = await hashFile(file);

      setStatus("Čitam hash iz Solana Memo transakcije...");
      const onChain = await readHashMemo(txSig);
      const onChainHash = onChain?.sha256;
      if (!onChainHash) throw new Error("On-chain memo nema sha256 polje.");

      if (localHash === onChainHash) {
        setStatus(`✅ VIDEO NIJE MIJENJAN\nlocal:  ${localHash}\nonchain: ${onChainHash}\nTX: ${txSig}`);
      } else {
        setStatus(`❌ VIDEO JE MIJENJAN (ILI KRIVI TX)\nlocal:  ${localHash}\nonchain: ${onChainHash}\nTX: ${txSig}`);
      }
    } catch (e) {
      console.error(e);
      setStatus("Greška pri provjeri integriteta.");
    }
  }

  return (
    <div style={{ padding: 24, fontFamily: "sans-serif", maxWidth: 980 }}>
      <h1>Video Storage + Solana integrity (Devnet)</h1>

      <h2>1) Usporedba 2 videa po hash-u</h2>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <div>
          <div><b>Video A</b></div>
          <input type="file" accept="video/*" onChange={(e) => setFileA(e.target.files?.[0] || null)} />
        </div>

        <div>
          <div><b>Video B</b></div>
          <input type="file" accept="video/*" onChange={(e) => setFileB(e.target.files?.[0] || null)} />
        </div>
      </div>

      <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={compareTwoHashes}>Usporedi hash A vs B</button>
        <button onClick={uploadA}>Upload A</button>
        <button onClick={uploadB}>Upload B</button>
        <button onClick={uploadBoth}>Upload oba</button>
      </div>

      {compareResult && <pre style={boxStyle}>{compareResult}</pre>}

      <hr style={{ margin: "24px 0" }} />

      <h2>2) Odaberi video iz Storage-a i provjeri integritet</h2>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <select
          value={selectedPath}
          onChange={(e) => setSelectedPath(e.target.value)}
          style={{ minWidth: 560 }}
        >
          {items.map((v) => (
            <option key={v.fullPath} value={v.fullPath}>
              {v.name}
            </option>
          ))}
        </select>

        <button onClick={verifySelectedVideo}>Provjeri integritet</button>
        <button onClick={refreshList}>Osvježi listu</button>
      </div>

      {selectedItem && (
        <div style={{ marginTop: 12, fontSize: 14, background: "#000", color: "#fff", padding: 12, borderRadius: 8 }}>
          <div><b>Path:</b> {selectedItem.fullPath}</div>
          <div><b>URL:</b> {selectedItem.url}</div>
          <div><b>TX (metadata):</b> {selectedItem.meta?.customMetadata?.txSig || "(nema)"}</div>
          <div><b>SHA (metadata):</b> {selectedItem.meta?.customMetadata?.sha256 || "(nema)"}</div>
          <div><b>Original name (metadata):</b> {selectedItem.meta?.customMetadata?.originalName || "(nema)"}</div>
        </div>
      )}

      {status && <pre style={boxStyle}>{status}</pre>}
    </div>
  );
}
