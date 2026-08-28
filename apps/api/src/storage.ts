import { Injectable, Logger } from '@nestjs/common';
import {
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { errorMessage, serviceUnavailable } from './errors';

const PRESIGNED_URL_TTL_SECONDS = 15 * 60;

@Injectable()
export class Storage {
  private readonly logger = new Logger(Storage.name);
  private readonly client: S3Client | null;
  readonly bucket: string;

  constructor() {
    const bucket = process.env.BUCKET_NAME;
    const endpoint = process.env.BUCKET_ENDPOINT;
    const accessKeyId = process.env.BUCKET_ACCESS_KEY_ID;
    const secretAccessKey = process.env.BUCKET_SECRET_ACCESS_KEY;
    this.bucket = bucket ?? '';

    if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
      this.client = null;
      this.logger.warn(
        'bucket variables are incomplete, photo upload and download are disabled',
      );
      return;
    }

    this.client = new S3Client({
      endpoint,
      region: process.env.BUCKET_REGION ?? 'auto',
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
    });
  }

  configured(): boolean {
    return this.client !== null;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const client = this.require();
    await client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async presignedUrl(key: string): Promise<string> {
    const client = this.require();
    return getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: PRESIGNED_URL_TTL_SECONDS },
    );
  }

  async healthy(): Promise<boolean> {
    if (this.client === null) return false;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return true;
    } catch (error) {
      this.logger.warn(`bucket is unreachable: ${errorMessage(error)}`);
      return false;
    }
  }

  private require(): S3Client {
    if (this.client === null) {
      throw serviceUnavailable('object storage is not configured');
    }
    return this.client;
  }
}
