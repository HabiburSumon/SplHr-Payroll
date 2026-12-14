import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';
import { ReviewNote } from './review-note.entity';

@Module({ imports: [TypeOrmModule.forFeature([ReviewNote])], controllers: [ReviewsController], providers: [ReviewsService] })
export class ReviewsModule {}
