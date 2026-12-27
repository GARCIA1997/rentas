import { PrismaClient } from '@prisma/client';

// Cliente compartido: cada `new PrismaClient()` abre su propio pool de conexiones.
export const prisma = new PrismaClient();
