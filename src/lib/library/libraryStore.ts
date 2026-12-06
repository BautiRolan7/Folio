/**
 * Persistent library of generated EPUBs (IndexedDB, local to this browser).
 */

import type { Chapter, ExtractedImage } from '../../types/studio';

/** Editable snapshot of the document, so a saved book can be reopened in the editor. */
export interface LibraryProject {
  chapters: Chapter[];
  images: Array<Omit<ExtractedImage, 'objectUrl'>>;
  metadata: { title: string; creator: string; language: string; bookColor: string };
}

export interface LibraryBook {
  id: string;
  title: string;
  creator: string;
  color: string;
  coverBlob?: Blob;
  epubBlob: Blob;
  fileName: string;
  chapters: number;
  words: number;
  createdAt: number;
  updatedAt: number;
  /** Present for books saved from this version on (older ones are re-imported from the EPUB). */
  project?: LibraryProject;
}

const DB_NAME = 'folio-epub-library';
const STORE = 'books';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('No se pudo abrir la biblioteca.'));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error('Error de la biblioteca.'));
      tx.onabort = () => reject(tx.error ?? new Error('Operación cancelada.'));
    });
  } finally {
    db.close();
  }
}

export async function listLibraryBooks(): Promise<LibraryBook[]> {
  const all = await withStore<LibraryBook[]>('readonly', (s) => s.getAll() as IDBRequest<LibraryBook[]>);
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveLibraryBook(book: LibraryBook): Promise<void> {
  await withStore('readwrite', (s) => s.put(book));
}

export async function deleteLibraryBook(id: string): Promise<void> {
  await withStore('readwrite', (s) => s.delete(id));
}

export function newLibraryId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `book_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
