import {
  absolutePreviewUrl,
  canOfferRevoke,
  grantState,
} from '../preview-grants';

jest.mock('lucide-react', () => ({
  RefreshCw: () => null,
  ShieldAlert: () => null,
}));

const NOW = Date.parse('2026-12-07T00:00:00.000Z');
const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('grantState', () => {
  it('is active until it expires', () => {
    expect(
      grantState(
        { expiresAt: '2026-12-08T00:00:00.000Z', revokedAt: null },
        NOW,
      ),
    ).toBe('active');
    expect(
      grantState(
        { expiresAt: '2026-12-07T00:00:00.000Z', revokedAt: null },
        NOW,
      ),
    ).toBe('expired');
  });

  it('reports revoked even when also expired', () => {
    expect(
      grantState(
        {
          expiresAt: '2026-12-01T00:00:00.000Z',
          revokedAt: '2026-11-30T00:00:00.000Z',
        },
        NOW,
      ),
    ).toBe('revoked');
  });
});

describe('canOfferRevoke', () => {
  it('offers revoke on the user’s own active link', () => {
    expect(canOfferRevoke({ createdById: ME }, 'active', ME, false)).toBe(true);
    expect(canOfferRevoke({ createdById: OTHER }, 'active', ME, false)).toBe(
      false,
    );
  });

  it('offers revoke on anyone’s link with canRevokeOthers', () => {
    expect(canOfferRevoke({ createdById: OTHER }, 'active', ME, true)).toBe(
      true,
    );
    expect(canOfferRevoke({ createdById: null }, 'active', ME, true)).toBe(
      true,
    );
  });

  it('never offers revoke on a dead link', () => {
    expect(canOfferRevoke({ createdById: ME }, 'expired', ME, true)).toBe(
      false,
    );
    expect(canOfferRevoke({ createdById: ME }, 'revoked', ME, true)).toBe(
      false,
    );
  });
});

describe('absolutePreviewUrl', () => {
  it('resolves the relative path against the editor origin', () => {
    expect(
      absolutePreviewUrl('/preview/abc', 'https://staging.hmtc-its.com'),
    ).toBe('https://staging.hmtc-its.com/preview/abc');
  });
});
