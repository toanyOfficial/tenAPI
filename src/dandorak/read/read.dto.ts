import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
export class DistrictPolicyQueryDto {
  @ApiProperty({ maxLength: 50 }) @IsString() @IsNotEmpty() @MaxLength(50) province!: string;
  @ApiProperty({ maxLength: 50 }) @IsString() @IsNotEmpty() @MaxLength(50) district!: string;
}
export class DistrictPolicyResponseDto {
  @ApiProperty() district!: string;
  // Physical INT UNSIGNED is exactly representable as a JSON number.
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 4294967295 }) deliveryFee!: number;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 4294967295 }) minimumOrderAmount!: number;
}
export class DistrictPolicyEnvelopeDto {
  @ApiProperty({ type: DistrictPolicyResponseDto }) data!: DistrictPolicyResponseDto;
  @ApiProperty({ format: 'uuid' }) requestId!: string;
}
