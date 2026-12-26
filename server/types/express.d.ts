export {};

declare global {
  namespace Express {
    interface Request {
      id?: string;
      rawBody?: Buffer;
      user?: {
        id: string;
        role: string;
        sid?: string;
      };
      userRef?: string;
      integrityVerdict?: Record<string, unknown>;
      deviceAttestation?: {
        platform: 'android' | 'ios';
        keyId?: string;
        verifiedAt: string;
      };
    }
  }
}
