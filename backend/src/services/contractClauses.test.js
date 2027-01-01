import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { splitFurnitureAmounts } from './contractClauses.js';
import { buildContractVariables, renderTemplate } from './pdfService.js';
import {
  AMUEBLADA_TEMPLATE,
  CASA_TEMPLATE,
  COAHUAYANA_TEMPLATE,
  CONTRACT_VARIABLES,
  LOCAL_TEMPLATE,
} from '../db/contractTemplates.js';

const MICHOACAN = 'Coahuayana de Hidalgo';
const COLIMA = 'Villa de Álvarez, Colima';

const contract = ({ city = MICHOACAN, propertyType = 'HOUSE', ...overrides } = {}) => ({
  startDate: new Date('2027-01-01'),
  endDate: new Date('2027-12-31'),
  durationMonths: 12,
  paymentDay: 5,
  monthlyRent: 9000,
  depositAmount: 9000,
  tenant: { fullName: 'Persona de Prueba' },
  representative: { fullName: 'Representante de Prueba' },
  property: { name: 'Casa 1', address: 'Calle 1', city, postalCode: '00000', propertyType, bedrooms: 2, bathrooms: 1 },
  ...overrides,
});

const furnished = (overrides) =>
  contract({ isFurnished: true, furnitureRent: 1500, inventory: [{ name: 'Cama', quantity: 2 }], ...overrides });

const render = (template, data, profile) =>
  renderTemplate(template, buildContractVariables(data, profile)).replace(/\s+/g, ' ');

describe('splitFurnitureAmounts', () => {
  test('las partes siempre suman el total', () => {
    const parts = splitFurnitureAmounts({ monthlyRent: 8333.33, depositAmount: 8333.33, furnitureRent: 1111.11 });
    assert.equal(Math.round((parts.houseRent + parts.furnitureRent) * 100), 833333);
    assert.equal(Math.round((parts.houseDeposit + parts.furnitureDeposit) * 100), 833333);
  });
});

describe('plantillas', () => {
  test('toda variable de las plantillas existe', () => {
    const variables = buildContractVariables(contract());
    for (const template of [CASA_TEMPLATE, AMUEBLADA_TEMPLATE, LOCAL_TEMPLATE, COAHUAYANA_TEMPLATE]) {
      for (const [, name] of template.matchAll(/{{\s*(\w+)\s*}}/g)) {
        assert.ok(name in variables, `falta ${name}`);
        assert.ok(CONTRACT_VARIABLES.includes(name) || name.startsWith('tenant_'), `sin declarar: ${name}`);
      }
    }
  });

  test('en Michoacán se rescinde por dos rentas consecutivas, no por una', () => {
    const html = render(CASA_TEMPLATE, contract());
    assert.match(html, /renta de dos meses consecutivos/);
    assert.doesNotMatch(html, /una o más mensualidades/);
  });

  test('un local en Michoacán usa las causas del código civil', () => {
    assert.match(render(LOCAL_TEMPLATE, contract({ propertyType: 'LOCAL' })), /una o más mensualidades/);
  });

  test('la renovación automática sigue mes a mes', () => {
    const html = render(CASA_TEMPLATE, contract({ autoRenewal: true, city: COLIMA }));
    assert.match(html, /mes a mes/);
    assert.match(html, /artículo 2368/);
    assert.doesNotMatch(html, /deberá desocupar y entregar EL INMUEBLE\. El contrato no se prorroga/);
  });

  test('sólo la versión electrónica remite a la hoja de firmas, también en el contrato de muebles', () => {
    const furnished = contract({ isFurnished: true, furnitureRent: 1000, inventory: [{ name: 'Sala' }] });
    const electronic = renderTemplate(AMUEBLADA_TEMPLATE, buildContractVariables(furnished, null, { isElectronic: true }));
    assert.equal(electronic.match(/Ver la hoja de firmas electrónicas/g).length, 4);
    assert.doesNotMatch(electronic, /por duplicado/);
    const paper = render(AMUEBLADA_TEMPLATE, furnished);
    assert.equal(paper.match(/firman por duplicado/g).length, 2);
    assert.doesNotMatch(paper, /medios electrónicos/);
  });

  test('escapa los datos capturados', () => {
    const html = render(CASA_TEMPLATE, contract({ tenant: { fullName: '<img src=x> & Hijos' } }));
    assert.doesNotMatch(html, /<img src=x>/);
    assert.match(html, /&lt;img src=x&gt; &amp; Hijos/);
  });

  test('las reglas y el aviso de privacidad se citan con un solo enlace', () => {
    for (const template of [CASA_TEMPLATE, LOCAL_TEMPLATE]) {
      const links = render(template, contract()).match(/href="[^"]*"/g);
      assert.equal(links.length, 2);
      assert.ok(links.every((link) => link.endsWith('/legal"')));
    }
  });

  test('el responsable de los datos sale del perfil legal', () => {
    const profile = { responsibleName: 'Responsable de Prueba', address: 'Domicilio de Prueba' };
    assert.match(render(CASA_TEMPLATE, contract(), profile), /Responsable de Prueba.*Domicilio de Prueba/);
    assert.match(render(CASA_TEMPLATE, contract()), /EL ARRENDADOR es responsable del tratamiento/);
  });
});

describe('casa amueblada', () => {
  test('en Michoacán agrega el contrato de muebles y separa la renta', () => {
    const html = render(AMUEBLADA_TEMPLATE, furnished());
    assert.match(html, /Contrato de Arrendamiento de Bienes Muebles/);
    assert.match(html, /renta mensual la cantidad de <strong>\$7,500\.00/);
    assert.match(html, /La renta de los muebles es de <strong>\$1,500\.00/);
    assert.doesNotMatch(html, /Anexo A/);
  });

  test('en Colima es un solo contrato con anexo y renta total', () => {
    const html = render(AMUEBLADA_TEMPLATE, furnished({ city: COLIMA }));
    assert.match(html, /Anexo A\. Inventario/);
    assert.match(html, /renta mensual la cantidad de <strong>\$9,000\.00/);
    assert.doesNotMatch(html, /Bienes Muebles/);
  });
});
