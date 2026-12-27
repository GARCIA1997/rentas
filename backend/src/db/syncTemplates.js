import {
  AMUEBLADA_TEMPLATE,
  CASA_TEMPLATE,
  COAHUAYANA_TEMPLATE,
  CONTRACT_VARIABLES,
  LOCAL_TEMPLATE,
} from './contractTemplates.js';

const TEMPLATES = [
  {
    id: 'seed-template-casa',
    name: 'Contrato Estándar - Casa Habitación',
    templateContent: CASA_TEMPLATE,
    propertyType: 'HOUSE',
    isDefault: true,
  },
  {
    id: 'seed-template-amueblada',
    name: 'Contrato Estándar - Casa Amueblada',
    templateContent: AMUEBLADA_TEMPLATE,
    propertyType: 'HOUSE',
    isFurnished: true,
  },
  {
    id: 'seed-template-local',
    name: 'Contrato Estándar - Local Comercial',
    templateContent: LOCAL_TEMPLATE,
    propertyType: 'LOCAL',
  },
  {
    id: 'seed-template-coahuayana',
    name: 'Contrato Detallado - Con Inventario y Convivencia',
    templateContent: COAHUAYANA_TEMPLATE,
    propertyType: null,
  },
];

// Lleva a la base el HTML de contractTemplates.js, que es de donde se generan los PDF.
export const syncTemplates = async (prisma, createdBy) => {
  for (const { id, name, templateContent, propertyType, isFurnished = false, isDefault = false } of TEMPLATES) {
    const content = { templateContent, variables: CONTRACT_VARIABLES, propertyType, isFurnished };
    await prisma.contractTemplate.upsert({
      where: { id },
      update: content,
      create: { id, name, isDefault, createdBy, ...content },
    });
  }
  return TEMPLATES.map(({ name }) => name);
};
