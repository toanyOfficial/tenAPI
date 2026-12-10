import { ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { VerifiedPrincipal } from '../../auth/auth';
import { DandorakReadRepository } from './read.repository';
import { DistrictPolicyQueryDto, DistrictPolicyResponseDto } from './read.dto';
@Injectable()
export class DandorakReadService {
  constructor(private readonly repository: DandorakReadRepository) {}
  async districtPolicy(principal: VerifiedPrincipal | undefined, query: DistrictPolicyQueryDto): Promise<DistrictPolicyResponseDto> {
    if (!principal?.service.id || !principal.user.subject || !principal.user.issuer) throw new UnauthorizedException();
    if (!principal.service.allowedDomains.includes('dandorak')) throw new ForbiddenException();
    // Shared district policy has no customer ownership. Object data endpoints require their own ownership rules.
    let row: Awaited<ReturnType<DandorakReadRepository['districtPolicy']>>;
    try { row = await this.repository.districtPolicy(query.province, query.district); }
    catch { throw new ServiceUnavailableException(); }
    if (!row) throw new NotFoundException();
    return { district: row.district, deliveryFee: row.delivery_fee, minimumOrderAmount: row.minimum_order_amount };
  }
}
