import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  IsOptional,
} from "class-validator";
export class RangeDto {
  @IsIn(["index", "date"]) mode!: "index" | "date";
  @IsString() @MaxLength(10) from!: string;
  @IsString() @MaxLength(10) to!: string;
}
export class ScanDto extends RangeDto {
  @IsString() @MaxLength(250) profile!: string;
  @IsOptional() @IsString() @MaxLength(60000) links?: string;
  @IsOptional() @IsIn(["true", "false"]) deferMetadata?: string;
}
export class DownloadDto {
  @IsUUID() scanId!: string;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(5000)
  @Matches(/^[A-Za-z0-9_-]+$/, { each: true })
  ids!: string[];
}
