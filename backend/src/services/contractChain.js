/**
 * Recorre un contrato y los que renovó, del más reciente al original. La entrega del inmueble y
 * el depósito pertenecen a toda la cadena, no a un solo contrato.
 */
export async function* contractChain(client, contractId, select = {}) {
  const visited = new Set();
  let id = contractId;
  while (id && !visited.has(id)) {
    visited.add(id);
    const contract = await client.contract.findUnique({
      where: { id },
      select: { ...select, id: true, previousContractId: true },
    });
    if (!contract) return;
    yield contract;
    id = contract.previousContractId;
  }
}
