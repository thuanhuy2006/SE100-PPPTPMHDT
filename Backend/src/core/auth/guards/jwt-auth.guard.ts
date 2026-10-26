import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase/supabase.service';

/**
 * ============================================================================
 * JWT AUTH GUARD
 * ============================================================================
 * Assigned to: SANG
 * Objective: Validate incoming Bearer JWT tokens with Supabase Auth.
 * ============================================================================
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private supabaseService: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or malformed Authorization Bearer token');
    }

    const token = authHeader.split(' ')[1];

    /**
     * TODO [GUARD-01] Verify JWT token with Supabase Auth
     * Assigned to: SANG
     *
     * Steps:
     * 1. Call `this.supabaseService.getClient().auth.getUser(token)`.
     * 2. If error or user is null:
     *    Throw UnauthorizedException('Invalid or expired token').
     * 3. Attach `user` object to `request.user`.
     * 4. Return true to proceed.
     */
    try {
      const {
        data: { user },
        error,
      } = await this.supabaseService.getClient().auth.getUser(token);

      if (error || !user) {
        throw new UnauthorizedException('Invalid or expired token');
      }

      request.user = user;
      return true;
    } catch {
      throw new UnauthorizedException('Authentication failed');
    }
  }
}
