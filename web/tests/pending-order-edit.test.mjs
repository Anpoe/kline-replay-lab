import test from 'node:test';
import assert from 'node:assert/strict';
import { modifyPendingOrderFromTradingCommand, normalizeTradingCommand } from '../app/lib/tradingCommands.ts';
import { entryProtectionError, pendingPriceError } from '../app/lib/orderPriceValidation.ts';
import { resizeRiskSizedPendingOrder } from '../app/lib/orderReservation.ts';

test('risk-sized pending orders recalculate quantity from edited entry and stop at the original budget', () => {
  const pending = { ...order, qty: 5, originalQty: 5, filledQty: 0, triggerPrice: 100, stopLoss: 96,
    sizingMode: 'risk-percent', riskBudget: 20, reservedMargin: 0, reservedCash: 500 };
  const options = { minimumQuantity: 1, quantityStep: 1, buyingPower: 1000, balance: 20000, capitalMode: true, profile: {} };
  const repriced = resizeRiskSizedPendingOrder({ ...pending, triggerPrice: 98 }, options);
  assert.equal(repriced.qty, 10);
  assert.equal(repriced.originalQty, 10);
  assert.equal(repriced.reservedCash, 980);
  assert.equal(repriced.riskBudget, 20);
  assert.equal(repriced.id, pending.id);
  const movedStop = resizeRiskSizedPendingOrder({ ...repriced, stopLoss: 94 }, options);
  assert.equal(movedStop.qty, 5);
  assert.equal(movedStop.reservedCash, 490);
  assert.throws(() => resizeRiskSizedPendingOrder({ ...pending, stopLoss: undefined }, options), /止损/);
  assert.equal(resizeRiskSizedPendingOrder({ ...pending, sizingMode: 'fixed' }, options).qty, 5);
  assert.equal(resizeRiskSizedPendingOrder({ ...pending, filledQty: 2 }, options).qty, 5);
  assert.equal(resizeRiskSizedPendingOrder({ ...pending, triggerPrice: 98 }, { ...options, buyingPower: 0 }).qty, 5);
});

const order={id:'one',action:'open',side:'buy',orderType:'limit',triggerPrice:99,stopLoss:95,takeProfit:110,qty:.03,filledQty:.02,originalQty:.05,reservedMargin:100,positionId:'p',decisionSubmissionId:'decision',createdAt:10};
const command=normalizeTradingCommand({commandId:'change',type:'modify-order',environment:'training',accountId:'training:one',market:'GOLD',instrumentId:'XAUUSD.GOLD',timestamp:20,observedAccountVersion:1,orderId:'one',triggerPrice:98,expectedTriggerPrice:99});

test('pending price changes preserve identity, partial fills, quantity and all other conditions',()=>{
  const changed=modifyPendingOrderFromTradingCommand([order],command,100,.01);
  assert.deepEqual(changed,[{...order,triggerPrice:98}]);assert.equal(order.triggerPrice,99);
});
test('changing the entry and recalculated target of a pending order is atomic', () => {
  const original = { ...order, takeProfit: 100 };
  const move = { ...command, triggerPrice: 101, takeProfit: 113 };
  assert.deepEqual(modifyPendingOrderFromTradingCommand([original], move, 105, .01), [{ ...original, triggerPrice: 101, takeProfit: 113 }]);
  assert.throws(() => modifyPendingOrderFromTradingCommand([original], { ...move, takeProfit: 113.005 }, 105, .01), /最小跳动单位/);
  assert.equal(original.takeProfit, 100);
});
test('pending price edits reject stale, filled, cancelled, crossed protection and invalid tick prices',()=>{
  for(const [orders,patch] of [[[],{}],[[{...order,orderType:'market'}],{}],[[order],{expectedTriggerPrice:98}],[[order],{triggerPrice:94}],[[order],{triggerPrice:101}],[[order],{triggerPrice:98.005}]]){
    assert.throws(()=>modifyPendingOrderFromTradingCommand(orders,{...command,...patch},100,.01));
  }
});
test('all four pending types retain strict quote direction and protective entry constraints',()=>{
  for(const [side,type,valid,bad] of [['buy','limit',99,101],['buy','stop',101,99],['sell','limit',101,99],['sell','stop',99,101]]){
    assert.equal(pendingPriceError(side,type,valid,100),'');assert.ok(pendingPriceError(side,type,bad,100));assert.ok(pendingPriceError(side,type,100,100));
  }
  assert.ok(entryProtectionError('buy',100,101,110));assert.ok(entryProtectionError('sell',100,110,101));assert.equal(entryProtectionError('buy',100,90,110),'');
});
