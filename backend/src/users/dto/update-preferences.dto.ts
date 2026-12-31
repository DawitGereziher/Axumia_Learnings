import {
  IsIn,
  IsOptional,
  ValidateIf,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  Validate,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  CALENDARS,
  SUPPORTED_LOCALES,
  isValidTimeZone,
} from '../../common/i18n/locales';

@ValidatorConstraint({ name: 'ianaTimeZone' })
class IanaTimeZone implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return isValidTimeZone(value);
  }
  defaultMessage() {
    return 'time_zone must be an IANA time zone such as Africa/Addis_Ababa';
  }
}

/** Language, time zone and calendar for the signed-in user (phase 6). null clears a choice. */
export class UpdatePreferencesDto {
  @ApiPropertyOptional({
    enum: SUPPORTED_LOCALES,
    nullable: true,
    description: 'Interface language; null follows the browser or device',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(SUPPORTED_LOCALES)
  locale?: string | null;

  @ApiPropertyOptional({
    example: 'Africa/Addis_Ababa',
    nullable: true,
    description: 'IANA time zone; null follows the device',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Validate(IanaTimeZone)
  time_zone?: string | null;

  @ApiPropertyOptional({ enum: CALENDARS })
  @IsOptional()
  @IsIn(CALENDARS)
  calendar?: string;
}
