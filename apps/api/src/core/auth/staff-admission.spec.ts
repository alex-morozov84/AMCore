import { Test } from '@nestjs/testing'

import { PRODUCT_ACCESS } from '@amcore/shared'

import { expectedAccess } from '../../product/access.test-support'
import { productStaffAdmission } from '../../product/staff-admission'

import { assertStaffPlacement, type StaffAdmission } from './staff-admission'

it('preserves the independent access requirements of this product', () => {
  expect({
    staff: productStaffAdmission.mode,
    signup: PRODUCT_ACCESS.signup.mode,
    organizationCreation: PRODUCT_ACCESS.organizationCreation.mode,
  }).toEqual(expectedAccess)
  assertStaffPlacement()
})

it('only a distinct staff session can require an extra grant', () => {
  const ordinary: StaffAdmission = { mode: 'authenticated' }
  const restricted: StaffAdmission = { mode: 'restricted', check: async () => true }
  assertStaffPlacement('path', ordinary)
  assertStaffPlacement('host', ordinary)
  assertStaffPlacement('host', restricted)
  expect(() => assertStaffPlacement('path', restricted)).toThrow(/requires.*host/)
  expect(() => assertStaffPlacement('host', { mode: 'restricted' } as StaffAdmission)).toThrow()
})

it('rejects a restricted path during Nest initialization even with another alias', () =>
  jest.isolateModulesAsync(async () => {
    jest.doMock('@amcore/shared', () => ({
      ...jest.requireActual('@amcore/shared'),
      PRODUCT_ADMIN_CONFIG: { version: 1, mode: 'path', alias: 'staff' },
    }))
    jest.doMock('../../product/staff-admission', () => ({
      productStaffAdmission: { mode: 'restricted', check: async () => true },
    }))
    const { MfaAuthorityReader } = await import('./mfa/mfa-authority-reader.service')
    const { MfaJwtAdmissionService } = await import('./mfa/mfa-jwt-admission.service')
    const module = await Test.createTestingModule({
      providers: [MfaJwtAdmissionService, { provide: MfaAuthorityReader, useValue: {} }],
    }).compile()
    try {
      await expect(module.init()).rejects.toThrow(/requires.*host/)
    } finally {
      await module.close()
    }
  }))
