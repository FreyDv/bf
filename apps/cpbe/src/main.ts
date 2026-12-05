import 'reflect-metadata';
import { bootstrap } from '@bf/nest-bootstrap';
import { AppModule } from './app.module.js';

await bootstrap(AppModule);
