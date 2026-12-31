import {
  ParseUUIDPipe,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  Query,
  Header,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { DAuthGuard } from '../common/guards/d-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import {
  CurrentUser,
  AuthUser,
} from '../common/decorators/current-user.decorator';
import { BookingsService } from './bookings.service';
import {
  AdminBookingsQueryDto,
  ConfirmBookingDto,
  CreateSlotDto,
  NoShowDto,
  RejectBookingDto,
  RequestBookingDto,
  RescheduleBookingDto,
} from './dto/booking.dto';
import { RequireVerifiedEmail } from '../identity/identity.decorators';
import { Audited } from '../identity/audited.decorator';
import { RequireParticipation } from '../privacy/age/participation.guard';

@ApiTags('Bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(private bookings: BookingsService) {}

  // ── Public ───────────────────────────────────────────────────────────────────

  @Get('slots/instructor/:profileId')
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary: 'Get available slots for an instructor (auth required)',
  })
  getInstructorSlots(@Param('profileId', ParseUUIDPipe) profileId: string) {
    return this.bookings.getInstructorSlots(profileId);
  }

  // ── Student ──────────────────────────────────────────────────────────────────

  /**
   * Creates booking (awaiting_payment) and returns Chapa checkoutUrl.
   * Student MUST complete payment — instructor is NOT notified until webhook fires.
   */
  @Post('request/:slotId')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard)
  @ApiOperation({
    summary:
      '[Student] Request a booking — immediately initiates payment (returns checkoutUrl)',
  })
  requestBooking(
    @Param('slotId') slotId: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: RequestBookingDto,
  ) {
    return this.bookings.requestBooking(
      user.id,
      slotId,
      '1-on-1',
      body?.notes,
      user.email,
      user.name,
    );
  }

  @Get('mine')
  @UseGuards(DAuthGuard)
  @ApiOperation({ summary: '[Student] List my bookings' })
  myBookings(@CurrentUser() user: AuthUser) {
    return this.bookings.getStudentBookings(user.id);
  }

  @Delete(':id/cancel')
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '[Student] Cancel a booking (only allowed before confirmation)',
  })
  cancelBooking(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.bookings.cancelBooking(id, user.id);
  }

  @Post(':id/reschedule')
  @UseGuards(DAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Student] Move a session to another free time of the same instructor; the instructor confirms again',
  })
  rescheduleBooking(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RescheduleBookingDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bookings.rescheduleBooking(id, user.id, body.slot_id);
  }

  @Get(':id/calendar.ics')
  @UseGuards(DAuthGuard)
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="axumia-session.ics"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The session as a calendar file (student or instructor)',
  })
  calendarFile(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bookings.calendarFile(id, user.id);
  }

  // ── Instructor ───────────────────────────────────────────────────────────────

  @Post('slots')
  @RequireParticipation()
  @RequireVerifiedEmail()
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] Create an availability slot' })
  createSlot(@CurrentUser() user: AuthUser, @Body() dto: CreateSlotDto) {
    return this.bookings.createSlot(user.id, dto);
  }

  @Get('slots/mine')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary: '[Instructor] My upcoming slots, booked or not, with prices',
  })
  mySlots(@CurrentUser() user: AuthUser) {
    return this.bookings.getMySlots(user.id);
  }

  @Delete('slots/:slotId')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '[Instructor] Delete a slot that has no bookings' })
  deleteSlot(
    @Param('slotId', ParseUUIDPipe) slotId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bookings.deleteSlot(slotId, user.id);
  }

  @Patch(':id/confirm')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({
    summary: '[Instructor] Confirm a paid booking and add meeting link',
  })
  confirm(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: ConfirmBookingDto,
  ) {
    return this.bookings.confirmBooking(id, user.id, body.meetingLink);
  }

  @Patch(':id/reject')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '[Instructor] Reject a pending booking (triggers student refund)',
  })
  reject(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: RejectBookingDto,
  ) {
    return this.bookings.rejectBooking(id, user.id, body?.reason);
  }

  @Get('instructor/mine')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('instructor', 'admin')
  @ApiOperation({ summary: '[Instructor] List my bookings' })
  instructorBookings(@CurrentUser() user: AuthUser) {
    return this.bookings.getInstructorBookings(user.id);
  }

  // ── Admin ────────────────────────────────────────────────────────────────────

  @Get('admin')
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: '[Admin] List bookings, newest first' })
  adminList(@Query() query: AdminBookingsQueryDto) {
    return this.bookings.listForAdmin(query.status, query.page ?? 1);
  }

  @Patch(':id/complete')
  @Audited('admin.booking.completed', {
    targetType: 'booking',
    targetParam: 'id',
  })
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Admin] Mark booking as completed — gates payout via session monitoring',
  })
  completeBooking(@Param('id') id: string) {
    return this.bookings.completeBooking(id, true);
  }

  @Patch(':id/no-show')
  @Audited('admin.booking.no_show', {
    targetType: 'booking',
    targetParam: 'id',
  })
  @UseGuards(DAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      '[Admin] Mark a confirmed booking as a no-show (instructor: refund; student: pay out)',
  })
  noShow(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: NoShowDto,
  ) {
    return this.bookings.markNoShow(id, user.id, body?.who ?? 'instructor');
  }
}
