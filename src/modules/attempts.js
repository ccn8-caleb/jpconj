// Attempt log: every answer, kept in IndexedDB (database "katachi", store "attempts").
// The scheduler's ProgressStore keeps one summary record per question; this keeps the history
// behind it, for mistake review and statistics.
//
// Record: { at, key, answer, correct, kind?, detail?, ms?, session }
//   at       time answered (ms since epoch)
//   key      the question's progress key ("食べる|past|neg|polite", see progress.js)
//   answer   what was typed
//   correct  boolean
//   kind     diagnosis of a wrong answer (diagnosis.js), with its detail
//   ms       response time, from the question appearing to Enter
//   session  id of the visit (page load) it happened in
//
// Without IndexedDB (private browsing in some browsers, Node tests) the log lives in memory.

const DB_NAME = "katachi";
const STORE = "attempts";
const DB_VERSION = 1;
export const MAX_ATTEMPTS = 100_000; // about 10 MB; the oldest are dropped beyond this

class MemoryBackend {
	constructor() {
		this.records = [];
	}
	async add(record) {
		this.records.push(record);
	}
	async all() {
		return [...this.records];
	}
	async count() {
		return this.records.length;
	}
	async deleteOldest(n) {
		this.records.splice(0, n);
	}
	async clear() {
		this.records = [];
	}
	async replaceAll(records) {
		this.records = [...records];
	}
}

const promisify = (request) =>
	new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

class IndexedDbBackend {
	constructor(db) {
		this.db = db;
	}
	static async open(idb) {
		const request = idb.open(DB_NAME, DB_VERSION);
		request.onupgradeneeded = () => {
			const store = request.result.createObjectStore(STORE, { autoIncrement: true });
			store.createIndex("key", "key");
			store.createIndex("at", "at");
		};
		return new IndexedDbBackend(await promisify(request));
	}
	store(mode) {
		return this.db.transaction(STORE, mode).objectStore(STORE);
	}
	add(record) {
		return promisify(this.store("readwrite").add(record));
	}
	all() {
		return promisify(this.store("readonly").getAll()); // insertion (chronological) order
	}
	count() {
		return promisify(this.store("readonly").count());
	}
	deleteOldest(n) {
		return new Promise((resolve, reject) => {
			const tx = this.db.transaction(STORE, "readwrite");
			let left = n;
			tx.objectStore(STORE).openCursor().onsuccess = (event) => {
				const cursor = event.target.result;
				if (!cursor || left-- <= 0) return;
				cursor.delete();
				cursor.continue();
			};
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
	}
	clear() {
		return promisify(this.store("readwrite").clear());
	}
	/** Replaces every record in one transaction (restores and sync). */
	replaceAll(records) {
		return new Promise((resolve, reject) => {
			const tx = this.db.transaction(STORE, "readwrite");
			const store = tx.objectStore(STORE);
			store.clear();
			for (const r of records) store.add(r);
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
	}
}

export class AttemptLog {
	constructor(backend, { session = Date.now().toString(36), max = MAX_ATTEMPTS } = {}) {
		this.backend = backend;
		this.session = session;
		this.max = max;
		this.persistent = backend instanceof IndexedDbBackend;
		this.added = 0;
	}

	/** Opens the IndexedDB log, falling back to memory when IndexedDB isn't available. */
	static async open({ indexedDB = globalThis.indexedDB, ...options } = {}) {
		if (indexedDB) {
			try {
				return new AttemptLog(await IndexedDbBackend.open(indexedDB), options);
			} catch (err) {
				console.warn("Attempt history isn't available in this browser; keeping it for this visit only", err);
			}
		}
		return new AttemptLog(new MemoryBackend(), options);
	}

	static inMemory(options) {
		return new AttemptLog(new MemoryBackend(), options);
	}

	/** Records an answer. `diagnosis` is diagnose()'s result for wrong answers. */
	async add({ key, answer, correct, diagnosis, ms, at = Date.now() }) {
		const record = { at, key, answer, correct, session: this.session };
		if (!correct && diagnosis?.kind) {
			record.kind = diagnosis.kind;
			if (diagnosis.detail && Object.keys(diagnosis.detail).length) record.detail = diagnosis.detail;
		}
		if (Number.isFinite(ms)) record.ms = Math.round(ms);
		await this.backend.add(record);
		// Trim occasionally rather than counting on every write
		if (++this.added % 500 === 0) await this.prune();
		return record;
	}

	async prune() {
		const count = await this.backend.count();
		if (count > this.max) await this.backend.deleteOldest(count - this.max);
	}

	all() {
		return this.backend.all();
	}

	async recent(n) {
		return (await this.backend.all()).slice(-n);
	}

	async forKey(key) {
		return (await this.backend.all()).filter((r) => r.key === key);
	}

	count() {
		return this.backend.count();
	}

	clear() {
		return this.backend.clear();
	}

	/** Replaces the whole history (oldest first), keeping at most `max`. */
	replaceAll(records) {
		return this.backend.replaceAll(records.slice(-this.max));
	}
}
