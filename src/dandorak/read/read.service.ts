import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DandorakReadRepository } from './read.repository';
import { DistrictPolicyQueryDto, DistrictPolicyResponseDto } from './read.dto';
@Injectable()
export class DandorakReadService {
  constructor(private readonly repository: DandorakReadRepository) {}
  async districtPolicy(query: DistrictPolicyQueryDto): Promise<DistrictPolicyResponseDto> {
    // Shared district policy has no customer ownership. Customer object endpoints compare metadata asserted by trusted local callers.
    let row: Awaited<ReturnType<DandorakReadRepository['districtPolicy']>>;
    try { row = await this.repository.districtPolicy(query.province, query.district); }
    catch { throw new ServiceUnavailableException(); }
    if (!row) throw new NotFoundException();
    return { district: row.district, deliveryFee: row.delivery_fee, minimumOrderAmount: row.minimum_order_amount };
  }
}
