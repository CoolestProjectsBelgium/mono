import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { verify } from 'jsonwebtoken';
import { LOGIN_AS_TOKEN_TTL_SECONDS, TokensService } from './tokens.service';

describe('TokensService', () => {
  let service: TokensService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TokensService,
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => 'test-secret' },
        },
      ],
    }).compile();

    service = module.get<TokensService>(TokensService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('signs a login-as token for the user that expires after five minutes', () => {
    const token = service.generateLoginAsToken(42, 'staff@example.test');
    const payload = verify(token, 'test-secret') as {
      userID: number;
      impersonatedBy: string;
      iat: number;
      exp: number;
    };

    expect(payload.userID).toBe(42);
    expect(payload.impersonatedBy).toBe('staff@example.test');
    expect(payload.exp - payload.iat).toBe(LOGIN_AS_TOKEN_TTL_SECONDS);
    expect(LOGIN_AS_TOKEN_TTL_SECONDS).toBe(300);
  });
});
