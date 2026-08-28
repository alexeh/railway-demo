import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { CatalogService } from './catalog.service';
import { Cache } from './redis';
import { Db } from './db';
import { Storage } from './storage';
import { TreesController } from './trees.controller';
import { TreesService } from './trees.service';

@Module({
  controllers: [AppController, TreesController],
  providers: [Db, Cache, Storage, TreesService, CatalogService],
})
export class AppModule {}
