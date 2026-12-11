process.env.DATABASE_URL = 'postgresql://adamsadmin:' + encodeURIComponent('Adams!Platform#27e82bd64ba01346') + '@adams-platform-pg.postgres.database.azure.com/postgres?sslmode=require';
const { pgStore } = await import('../lib/db/server');
const { Timestamp, increment, serverTimestamp } = await import('../lib/db/types');

const course = await pgStore.getDoc('lms_courses', '0s3SoY8qmcAlyd6tQk7U');
console.log('GET:', course.id, JSON.stringify(course.data()?.title), 'createdAt.seconds=', (course.data()?.createdAt as any)?.seconds);

const pubs = await pgStore.getDocs({ collection: 'lms_courses', wheres: [{field:'isPublished',op:'==',value:true}], orderBys: [{field:'title',dir:'asc'}], limitCount: 3 });
console.log('QUERY published:', pubs.map(s=>s.id).join(','));

const id = await pgStore.addDoc('_smoke', { n: 1, arr: ['a'], ts: serverTimestamp(), nested: { a: Timestamp.fromMillis(1700000000000) } });
await pgStore.updateDoc('_smoke', id, { n: increment(4), 'nested.b': 'x' });
const data = (await pgStore.getDoc('_smoke', id)).data() as any;
console.log('WRITE: n=', data.n, 'arr=', JSON.stringify(data.arr), 'ts.seconds=', data.ts?.seconds, 'nested.b=', data.nested?.b);

await pgStore.setDoc('_smoke', id, { keep: 'yes' }, true);
const d2 = (await pgStore.getDoc('_smoke', id)).data() as any;
console.log('MERGE: n=', d2.n, 'keep=', d2.keep);

await pgStore.runTransaction(async (tx) => { tx.update('_smoke', id, { n: increment(1) }); });
console.log('TX n=', ((await pgStore.getDoc('_smoke', id)).data() as any).n);

await pgStore.deleteDoc('_smoke', id);
console.log('DELETE ok');
process.exit(0);
