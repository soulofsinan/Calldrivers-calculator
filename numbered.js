// Shared by the browser and emulator tests. Some Firestore clients see a
// conflict as a rules denial when another transaction has just used the ID.
export async function saveNumbered(db, record, isCurrent, { doc, runTransaction, getDocFromServer }) {
  const counter = doc(db, 'counters', 'calculations');
  for (let retry = 0; ; retry++) {
    let number;
    try {
      return await runTransaction(db, async (tx) => {
        const current = await tx.get(counter);
        if (!isCurrent()) throw Error('Session changed');
        number = (current.data()?.number ?? 0) + 1;
        tx.set(counter, { number });
        tx.set(doc(db, 'calculations', 'cd-' + number), { ...record, number });
        return number;
      });
    } catch (error) {
      if (error.code !== 'permission-denied' || !number || !isCurrent() || retry >= 4) throw error;
      const latest = await getDocFromServer(counter);
      if ((latest.data()?.number ?? 0) < number) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 + Math.random() * 150 * (retry + 1)));
    }
  }
}
