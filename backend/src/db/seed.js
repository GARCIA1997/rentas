import { PrismaClient } from '@prisma/client';
import bcryptjs from 'bcryptjs';
import { syncTemplates } from './syncTemplates.js';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  // Remove old demo admin from earlier seed runs, if present
  await prisma.user.deleteMany({ where: { phone: '5551234567' } });

  // La contraseña del admin nunca va en el repositorio: se toma de SEED_ADMIN_PASSWORD.
  // El valor por defecto sólo sirve para entornos desechables (CI, local); en cualquier
  // instalación real hay que definir la variable.
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'changeme-dev-only';
  if (!process.env.SEED_ADMIN_PASSWORD) {
    console.warn('⚠️  SEED_ADMIN_PASSWORD no está definida; se usa la contraseña de desarrollo.');
  }
  const adminPasswordHash = await bcryptjs.hash(adminPassword, 10);

  // Datos del admin inicial, parametrizados para no fijar en el repositorio los de una
  // persona real. `update: {}` deja intacta la cuenta si ya existe: re-sembrar no pisa
  // la contraseña vigente.
  const adminPhone = process.env.SEED_ADMIN_PHONE || '5550000000';

  const admin = await prisma.user.upsert({
    where: { phone: adminPhone },
    update: {},
    create: {
      phone: adminPhone,
      passwordHash: adminPasswordHash,
      firstName: process.env.SEED_ADMIN_FIRST_NAME || 'Admin',
      lastName: process.env.SEED_ADMIN_LAST_NAME || 'KsaRed',
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  });

  console.log(`✅ Admin user created: ${admin.phone}`);

  const representative = await prisma.representative.upsert({
    where: { id: 'seed-representative-1' },
    update: {},
    create: {
      id: 'seed-representative-1',
      fullName: `${admin.firstName} ${admin.lastName}`,
      position: 'Administrador',
      createdBy: admin.id,
      isActive: true,
    },
  });

  console.log(`✅ Representative created: ${representative.fullName}`);

  const property1Data = {
    ownerId: admin.id,
    name: 'Casa Los Pinos #12',
    address: 'Calle Los Pinos 12',
    city: 'Coahuayana de Hidalgo',
    postalCode: '60920',
    propertyType: 'HOUSE',
    status: 'LIBRE',
    rentalPrice: 8500,
    waterIncluded: false,
    bedrooms: 3,
    bathrooms: 2,
  };

  const property1 = await prisma.property.upsert({
    where: { id: 'seed-property-1' },
    update: property1Data,
    create: { id: 'seed-property-1', ...property1Data },
  });

  const property2Data = {
    ownerId: admin.id,
    name: 'Local Centro #3',
    address: 'Av. Madero 100, Local 3',
    city: 'Villa de Álvarez, Colima',
    postalCode: '28979',
    propertyType: 'LOCAL',
    status: 'LIBRE',
    rentalPrice: 12000,
    waterIncluded: true,
    bedrooms: null,
    bathrooms: 1,
  };

  const property2 = await prisma.property.upsert({
    where: { id: 'seed-property-2' },
    update: property2Data,
    create: {
      id: 'seed-property-2',
      ...property2Data,
    },
  });

  console.log(`✅ Properties created: ${property1.name}, ${property2.name}`);

  const templates = await syncTemplates(prisma, admin.id);
  console.log(`✅ Contract templates created: ${templates.join(', ')}`);

  console.log('🌱 Seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
