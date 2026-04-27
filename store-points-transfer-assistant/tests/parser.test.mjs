import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const parser = require("../src/parser.js");

const sample = "小红书 誉词甄选旗舰店 点数转 麦芽服饰 悟荟服饰 点数转 麦芽服饰";
const parsedSample = parser.parseTransferRequest(sample);
assert.deepEqual(parsedSample.sourceStores, ["誉词甄选旗舰店", "悟荟服饰"]);
assert.equal(parsedSample.targetStore, "麦芽服饰");
assert.equal(parsedSample.sourceQuery, "誉词甄选旗舰店,悟荟服饰");
assert.equal(parsedSample.platform, "小红书-稿定商品");
assert.equal(parsedSample.confidence, "high");

const configured = parser.parseTransferRequest("微信小店 A店 点数转 B店", {
  platformFallback: "小红书-稿定商品",
  platformOptions: "小红书-稿定商品\n微信小店-稿定商品\n抖音-稿定商品\n抖音-稿定商品（小时达）"
});
assert.equal(configured.platform, "微信小店-稿定商品");

const douyin = parser.parseTransferRequest("抖店 A店 点数转 B店", {
  platformFallback: "小红书-稿定商品",
  platformOptions: "小红书-稿定商品\n抖音-稿定商品\n抖音-稿定商品（小时达）"
});
assert.equal(douyin.platform, "抖音-稿定商品");

const douyinInstant = parser.parseTransferRequest("抖店小时达 A店 点数转 B店", {
  platformFallback: "小红书-稿定商品",
  platformOptions: "小红书-稿定商品\n抖音-稿定商品\n抖音-稿定商品（小时达）"
});
assert.equal(douyinInstant.platform, "抖音-稿定商品（小时达）");

const compact = parser.parseTransferRequest("A旗舰店点数转B服饰");
assert.deepEqual(compact.sourceStores, ["A旗舰店"]);
assert.equal(compact.targetStore, "B服饰");

const amount = parser.parseTransferRequest("小红书 A店 点数转 B店 扣10000点");
assert.equal(amount.explicitAmount, -10000);

const fallback = parser.parseTransferRequest("来源一,来源二,目标店");
assert.deepEqual(fallback.sourceStores, ["来源一", "来源二"]);
assert.equal(fallback.targetStore, "目标店");

console.log("parser tests passed");
