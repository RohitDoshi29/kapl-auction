import {
  firestore as db,
  auth,
} from './client';
import {
  collection,
  doc,
  getDocs,
  getDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  QueryConstraint,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  onSnapshot,
  QuerySnapshot,
  DocumentData,
} from 'firebase/firestore';

// Wrapper to provide Supabase-like API with Firebase
export class FirebaseDB {
  private collectionName: string;

  constructor(collectionName: string) {
    this.collectionName = collectionName;
  }

  static from(collectionName: string) {
    return new FirebaseDB(collectionName);
  }

  select(...columns: string[]) {
    // Store columns for later filtering (Firebase fetches entire documents)
    (this as any).selectedColumns = columns;
    return this;
  }

  eq(field: string, value: any) {
    (this as any).constraints = (this as any).constraints || [];
    (this as any).constraints.push(where(field, '==', value));
    return this;
  }

  order(field: string, options?: { ascending?: boolean }) {
    (this as any).orderBy = { field, ascending: options?.ascending ?? true };
    return this;
  }

  limit(n: number) {
    (this as any).limit = n;
    return this;
  }

  async select_query() {
    const constraints: QueryConstraint[] = (this as any).constraints || [];
    if ((this as any).orderBy) {
      const direction = (this as any).orderBy.ascending ? 'asc' : 'desc';
      constraints.push(orderBy((this as any).orderBy.field, direction));
    }
    if ((this as any).limit) {
      constraints.push(limit((this as any).limit));
    }

    const q = query(collection(db, this.collectionName), ...constraints);
    const snapshot = await getDocs(q);
    let data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    // Filter columns if specified
    if ((this as any).selectedColumns?.length) {
      data = data.map((doc) => {
        const filtered: any = { id: doc.id };
        (this as any).selectedColumns.forEach((col: string) => {
          if (col in doc) filtered[col] = doc[col];
        });
        return filtered;
      });
    }

    return { data, error: null };
  }

  async single() {
    const { data, error } = await this.select_query();
    return { data: data?.[0] || null, error };
  }

  async maybeSingle() {
    const { data, error } = await this.select_query();
    return { data: data?.[0] || null, error };
  }

  insert(values: any) {
    (this as any).insertData = values;
    return {
      select: async () => {
        const ref = collection(db, this.collectionName);
        const docRef = await addDoc(ref, values);
        return { data: { id: docRef.id, ...values }, error: null };
      },
    };
  }

  async update(values: any) {
    if (!(this as any).constraints?.length) {
      return { error: new Error('No constraints provided for update') };
    }
    const constraint = (this as any).constraints[0];
    // Extract field and value from constraint
    const docRef = doc(db, this.collectionName, constraint.field);
    await updateDoc(docRef, values);
    return { error: null };
  }

  async delete() {
    if (!(this as any).constraints?.length) {
      return { error: new Error('No constraints provided for delete') };
    }
    const { data } = await this.select_query();
    for (const row of data) {
      await deleteDoc(doc(db, this.collectionName, row.id));
    }
    return { error: null };
  }

  on(
    event: 'INSERT' | 'UPDATE' | 'DELETE' | '*',
    callback: (data: any) => void
  ) {
    const constraints = (this as any).constraints || [];
    const q = query(collection(db, this.collectionName), ...constraints);

    const unsubscribe = onSnapshot(q, (snapshot: QuerySnapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (event === '*' || event === 'INSERT') {
          if (change.type === 'added') {
            callback({ ...change.doc.data(), id: change.doc.id });
          }
        }
        if (event === '*' || event === 'UPDATE') {
          if (change.type === 'modified') {
            callback({ ...change.doc.data(), id: change.doc.id });
          }
        }
        if (event === '*' || event === 'DELETE') {
          if (change.type === 'removed') {
            callback({ ...change.doc.data(), id: change.doc.id });
          }
        }
      });
    });

    return { unsubscribe };
  }

  rpc(funcName: string, params: any) {
    // Firebase doesn't have RPC, would need Cloud Functions
    throw new Error(`RPC functions not yet implemented in Firebase: ${funcName}`);
  }
}

export const firebaseDB = FirebaseDB.from;
export default firebaseDB;
