import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveJurisdiction,
  resolveTenancyLaw,
  maxLegalTermYears,
  checkStatutoryCompliance,
  buildLegalBasisText,
  buildJurisdictionText,
  requiresSeparateFurnitureContract,
} from './legalFramework.js';

describe('resolveJurisdiction', () => {
  test('mapea las ciudades dadas de alta a su entidad', () => {
    assert.equal(resolveJurisdiction('Coahuayana de Hidalgo').state, 'Michoacán de Ocampo');
    assert.equal(resolveJurisdiction('Villa de Álvarez, Colima').state, 'Colima');
  });

  test('tolera variaciones de captura y acentos', () => {
    assert.equal(resolveJurisdiction('COAHUAYANA').state, 'Michoacán de Ocampo');
    assert.equal(resolveJurisdiction('Villa de Alvarez').state, 'Colima');
  });

  test('cae al default cuando la ciudad es desconocida o falta', () => {
    assert.equal(resolveJurisdiction('Ciudad Inventada').state, 'Michoacán de Ocampo');
    assert.equal(resolveJurisdiction().state, 'Michoacán de Ocampo');
  });
});

describe('resolveTenancyLaw', () => {
  const michoacan = resolveJurisdiction('Coahuayana de Hidalgo');
  const colima = resolveJurisdiction('Villa de Álvarez, Colima');

  test('la Ley Inquilinaria de Michoacán aplica sólo a vivienda', () => {
    assert.ok(resolveTenancyLaw(michoacan, 'HOUSE'));
    assert.equal(resolveTenancyLaw(michoacan, 'LOCAL'), null);
  });

  test('Colima no tiene ley inquilinaria registrada', () => {
    assert.equal(resolveTenancyLaw(colima, 'HOUSE'), null);
  });
});

describe('maxLegalTermYears', () => {
  test('10 años para habitación y 15 para comercio', () => {
    assert.equal(maxLegalTermYears('HOUSE'), 10);
    assert.equal(maxLegalTermYears('LOCAL'), 15);
  });
});

describe('checkStatutoryCompliance', () => {
  const vivienda = (extra) => ({
    city: 'Coahuayana de Hidalgo',
    propertyType: 'HOUSE',
    monthlyRent: 8500,
    depositAmount: 8500,
    durationMonths: 12,
    ...extra,
  });

  test('un contrato conforme no genera observaciones', () => {
    assert.deepEqual(checkStatutoryCompliance(vivienda()), []);
  });

  test('señala el depósito mayor a un mes (art. 15)', () => {
    const issues = checkStatutoryCompliance(vivienda({ depositAmount: 17000 }));
    assert.equal(issues.length, 1);
    assert.match(issues[0], /art\. 15/);
  });

  test('señala el plazo menor a un año (art. 14)', () => {
    const issues = checkStatutoryCompliance(vivienda({ durationMonths: 6 }));
    assert.equal(issues.length, 1);
    assert.match(issues[0], /art\. 14/);
  });

  test('no aplica los topes a locales comerciales', () => {
    const issues = checkStatutoryCompliance(vivienda({ propertyType: 'LOCAL', depositAmount: 34000 }));
    assert.deepEqual(issues, []);
  });

  test('no aplica los topes fuera de Michoacán', () => {
    const issues = checkStatutoryCompliance(
      vivienda({ city: 'Villa de Álvarez, Colima', depositAmount: 25500 })
    );
    assert.deepEqual(issues, []);
  });

  test('señala un aumento mayor al 10% respecto al contrato anterior', () => {
    assert.deepEqual(checkStatutoryCompliance(vivienda({ previousRent: 8000 })), []);
    const issues = checkStatutoryCompliance(vivienda({ previousRent: 7000 }));
    assert.equal(issues.length, 1);
    assert.match(issues[0], /21\.4%.*art\. 4/);
  });

  test('un aumento de exactamente 10% está permitido', () => {
    assert.deepEqual(checkStatutoryCompliance(vivienda({ monthlyRent: 9350, previousRent: 8500 })), []);
  });

  test('señala el plazo que rebasa el máximo legal', () => {
    const issues = checkStatutoryCompliance(
      vivienda({ city: 'Villa de Álvarez, Colima', durationMonths: 121 })
    );
    assert.equal(issues.length, 1);
    assert.match(issues[0], /10 años.*2288/);
  });

  test('la vivienda amueblada en Michoacán debe separar la renta de los muebles (art. 13)', () => {
    assert.match(checkStatutoryCompliance(vivienda({ isFurnished: true }))[0], /art\. 13/);
    assert.deepEqual(checkStatutoryCompliance(vivienda({ isFurnished: true, furnitureRent: 1500 })), []);
    assert.deepEqual(
      checkStatutoryCompliance(vivienda({ isFurnished: true, city: 'Villa de Álvarez, Colima' })),
      []
    );
  });

  test('no revienta cuando la renta es cero', () => {
    assert.doesNotThrow(() => checkStatutoryCompliance(vivienda({ monthlyRent: 0 })));
  });
});

describe('textos legales', () => {
  const michoacan = resolveJurisdiction('Coahuayana de Hidalgo');
  const colima = resolveJurisdiction('Villa de Álvarez, Colima');

  test('la vivienda en Michoacán invoca la Ley Inquilinaria', () => {
    const texto = buildLegalBasisText(michoacan, 'HOUSE');
    assert.match(texto, /Ley Inquilinaria del Estado de Michoacán/);
    assert.match(texto, /irrenunciables/);
    assert.match(texto, /10 años/);
  });

  test('el local comercial en Michoacán no la invoca y usa 15 años', () => {
    const texto = buildLegalBasisText(michoacan, 'LOCAL');
    assert.doesNotMatch(texto, /Ley Inquilinaria/);
    assert.match(texto, /15 años/);
  });

  test('Colima cita su articulado verificado', () => {
    const texto = buildLegalBasisText(colima, 'HOUSE');
    assert.match(texto, /Código Civil para el Estado de Colima/);
    assert.match(texto, /2288/); // objeto y plazos
    assert.match(texto, /2379/); // causas de rescisión
  });

  test('Michoacán cita los artículos de su código civil', () => {
    const texto = buildLegalBasisText(michoacan, 'LOCAL');
    assert.match(texto, /1559 a 1657/);
    assert.match(texto, /1650 causas de/);
  });

  test('sólo la vivienda en Michoacán separa el contrato de los muebles', () => {
    assert.equal(requiresSeparateFurnitureContract(michoacan, 'HOUSE'), true);
    assert.equal(requiresSeparateFurnitureContract(colima, 'HOUSE'), false);
  });

  test('la jurisdicción nombra la entidad y salva las normas de orden público', () => {
    const texto = buildJurisdictionText(michoacan, 'HOUSE');
    assert.match(texto, /Estado de Michoacán de Ocampo/);
    assert.match(texto, /se tendrán por no puestas/);
  });
});
