// pass the transaction client, so the audit row is saved or rolled back
// together with the change it describes
export function writeAudit(tx, { actorId, entity, entityId, action, oldValue, newValue }) {
  return tx.auditLog.create({
    data: { actorId, entity, entityId, action, oldValue, newValue },
  });
}
