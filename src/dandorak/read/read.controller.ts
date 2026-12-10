import { ApiAccess } from '../../auth/auth';
import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { ErrorResponseDto } from '../../common/dto';
import {
  DistrictPolicyEnvelopeDto,
  DistrictPolicyQueryDto,
  DistrictPolicyResponseDto,
} from './read.dto';
import { DandorakReadService } from './read.service';
@ApiBearerAuth('service')
@ApiTags('dandorak-policy')
@Controller('dandorak/customer')
export class DandorakReadController {
  constructor(private readonly service: DandorakReadService) {}
  @Get('district-policy')
  @ApiAccess('DDK-004')
  @ApiOperation({
    operationId: 'DDK-004',
    summary: '지역별 최소주문금액·배송비',
    description: 'Requires a configured signed service credential with scope DDK-004.',
  })
  @ApiOkResponse({ type: DistrictPolicyEnvelopeDto })
  @ApiResponse({ status: 400, type: ErrorResponseDto })
  @ApiResponse({ status: 401, type: ErrorResponseDto })
  @ApiResponse({ status: 403, type: ErrorResponseDto })
  @ApiResponse({ status: 404, type: ErrorResponseDto })
  @ApiResponse({ status: 503, type: ErrorResponseDto })
  districtPolicy(
    @Req() request: RequestWithId,
    @Query() query: DistrictPolicyQueryDto
  ): Promise<DistrictPolicyResponseDto> {
    return this.service.districtPolicy(request.principal, query);
  }
}
