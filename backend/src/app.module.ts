import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { CryptoModule } from './common/crypto/crypto.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { JwtAuthGuard, PasswordChangeGuard, PermissionsGuard } from './common/guards/guards';
import { envSchema } from './config/env.validation';
import { buildDataSourceOptions } from './database/typeorm.config';
import { AuditModule } from './modules/audit/audit.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrganisationModule } from './modules/organisation/organisation.module';
import { ProbationModule } from './modules/probation/probation.module';
import { RecruitmentModule } from './modules/recruitment/recruitment.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { SeparationModule } from './modules/separation/separation.module';
import { TrainingModule } from './modules/training/training.module';
import { LeaveAttendanceModule } from './modules/leave-attendance/leave-attendance.module';
import { MovementsModule } from './modules/movements/movements.module';
import { DailyLabourModule } from './modules/daily-labour/daily-labour.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { AuthModule } from './modules/auth/auth.module';
import { DepartmentsModule } from './modules/departments/departments.module';
import { DesignationsModule } from './modules/designations/designations.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { HealthModule } from './modules/health/health.module';
import { RbacModule } from './modules/rbac/rbac.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({
        pinoHttp: {
          level: c.get('NODE_ENV') === 'test' ? 'silent' : c.get<string>('LOG_LEVEL', 'info'),
          genReqId: (req, res) => {
            const id = (req.headers['x-request-id'] as string) || randomUUID();
            res.setHeader('x-request-id', id);
            return id;
          },
          // Never log credentials, tokens or cookies.
          redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', 'req.body.password', 'req.body.newPassword', 'req.body.currentPassword'],
          autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/api/health') },
          transport: c.get('NODE_ENV') === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
        },
      }),
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) =>
        buildDataSourceOptions({
          DB_HOST: c.get('DB_HOST'),
          DB_PORT: String(c.get('DB_PORT')),
          DB_USER: c.get('DB_USER'),
          DB_PASSWORD: c.get('DB_PASSWORD'),
          DB_NAME: c.get('DB_NAME'),
          DB_SSL: String(c.get('DB_SSL')),
          DB_POOL_MAX: process.env.DB_POOL_MAX,
        } as NodeJS.ProcessEnv),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) => [
        { ttl: c.get<number>('THROTTLE_TTL_SECONDS', 60) * 1000, limit: c.get<number>('THROTTLE_LIMIT', 120) },
      ],
    }),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    CryptoModule,
    AuditModule,
    NotificationsModule,
    OrganisationModule,
    RbacModule,
    UsersModule,
    AuthModule,
    DepartmentsModule,
    DesignationsModule,
    EmployeesModule,
    RecruitmentModule,
    SeparationModule,
    ProbationModule,
    TrainingModule,
    LeaveAttendanceModule,
    MovementsModule,
    DailyLabourModule,
    PayrollModule,
    ReviewsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PasswordChangeGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
