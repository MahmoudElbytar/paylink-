import { Body, Controller, Get, Headers, Param, Patch, Post, UnauthorizedException, BadRequestException, Header } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Accounts } from './accounts/accounts';
import { Catalog } from './catalog/catalog';
import { Operations } from './events/operations';
import { Payments } from './payments/payments';
import { textValue } from './policy/config';
import { openapi } from './openapi';

type Data=Record<string,unknown>;
@Controller()
export class Api {
  constructor(private readonly accounts:Accounts,private readonly catalog:Catalog,private readonly payments:Payments,private readonly ops:Operations) {}
  @Get('openapi.json') spec(){return openapi;}
  @Get() @Header('Content-Type','text/plain; charset=utf-8')
  home(){return 'PayLink classroom backend. API schema: /openapi.json. Run npm run demo for a local client.';}
  @Post('accounts') register(@Body() p:Data){return this.accounts.register(p??{});}
  @Post('auth/login') login(@Body() p:Data){return this.accounts.login(p??{});}
  @Get('me') me(@Headers('authorization') h?:string){return this.accounts.actor(h);}
  @Get('wallet') async wallet(@Headers('authorization') h?:string){return this.accounts.wallet(await this.accounts.actor(h));}
  @Get('wallet/history') async ledger(@Headers('authorization') h?:string){return this.accounts.wallet(await this.accounts.actor(h),true);}
  @Post('wallet/topups') async topup(@Body() p:Data,@Headers('authorization') h?:string){return this.accounts.topup(await this.accounts.actor(h),p??{});}
  @Get('billers') billers(){return this.catalog.list();}
  @Get('billers/:code') biller(@Param('code') code:string){return this.catalog.list(code);}
  @Post('bills/inquiry') async inquiry(@Body() p:Data,@Headers('authorization') h?:string){
    await this.accounts.actor(h);return this.payments.inquiry(p??{});
  }
  @Post('payments') async pay(@Body() p:Data,@Headers('idempotency-key') key:string|undefined,@Headers('authorization') h?:string){
    return this.payments.pay(await this.accounts.actor(h),key,p??{});
  }
  @Get('payments') async paymentsList(@Headers('authorization') h?:string){return this.payments.history(await this.accounts.actor(h));}
  @Get('payments/:ref') async lookup(@Param('ref') ref:string,@Headers('authorization') h?:string){return this.payments.lookup(await this.accounts.actor(h),ref);}
  @Post('callbacks/topupnet') async callback(@Body() p:Data,@Headers('x-callback-token') token?:string){
    const expected=process.env.TOPUP_CALLBACK_TOKEN ?? 'local-demo-callback';
    const provided=Buffer.from(token??''), known=Buffer.from(expected);
    if(!known.length||provided.length!==known.length||!timingSafeEqual(provided,known))throw new UnauthorizedException('Invalid callback token');
    const reference=textValue(p?.reference,'reference');
    if(p.status!=='success' && p.status!=='failed')throw new BadRequestException('Unknown callback status');
    const payment=await this.payments.resolve(reference,p.status==='success'?'paid':'failed',undefined,true);
    return {reference,state:payment.state};
  }
  @Get('notifications') async notificationList(@Headers('authorization') h?:string){return this.ops.notifications(await this.accounts.actor(h));}
  @Post('admin/billers') async billerAdd(@Body() p:Data,@Headers('authorization') h?:string){return this.catalog.biller(await this.accounts.actor(h),undefined,p??{});}
  @Patch('admin/billers/:id') async billerEdit(@Param('id') id:string,@Body() p:Data,@Headers('authorization') h?:string){return this.catalog.biller(await this.accounts.actor(h),id,p??{});}
  @Post('admin/billers/:id/services') async serviceAdd(@Param('id') id:string,@Body() p:Data,@Headers('authorization') h?:string){return this.catalog.changeService(await this.accounts.actor(h),id,undefined,p??{});}
  @Patch('admin/billers/:id/services/:sid') async serviceEdit(@Param('id') id:string,@Param('sid') sid:string,@Body() p:Data,@Headers('authorization') h?:string){return this.catalog.changeService(await this.accounts.actor(h),id,sid,p??{});}
  @Get('admin/config') async config(@Headers('authorization') h?:string){return this.ops.config(await this.accounts.actor(h));}
  @Patch('admin/config/:key') async changeConfig(@Param('key') key:string,@Body() p:Data,@Headers('authorization') h?:string){return this.ops.changeConfig(await this.accounts.actor(h),key,p?.value);}
  @Post('admin/accounts/:id/verify') async verify(@Param('id') id:string,@Headers('authorization') h?:string){return this.accounts.manage(await this.accounts.actor(h),id,'verify');}
  @Post('admin/accounts/:id/block') async block(@Param('id') id:string,@Headers('authorization') h?:string){return this.accounts.manage(await this.accounts.actor(h),id,'block');}
  @Post('admin/accounts/:id/unblock') async unblock(@Param('id') id:string,@Headers('authorization') h?:string){return this.accounts.manage(await this.accounts.actor(h),id,'unblock');}
  @Patch('admin/accounts/:id/role') async editRole(@Param('id') id:string,@Body() p:Data,@Headers('authorization') h?:string){return this.accounts.manage(await this.accounts.actor(h),id,'role',p??{});}
  @Post('settlements') async settle(@Body() p:Data,@Headers('authorization') h?:string){return this.ops.settlement(await this.accounts.actor(h),p??{});}
  @Get('reconciliation') async reports(@Headers('authorization') h?:string){return this.ops.reconciliation(await this.accounts.actor(h));}
  @Get('reconciliation/:id') async report(@Param('id') id:string,@Headers('authorization') h?:string){return this.ops.reconciliation(await this.accounts.actor(h),id);}
  @Get('admin/audit') async audit(@Headers('authorization') h?:string){return this.ops.auditLog(await this.accounts.actor(h));}
}
