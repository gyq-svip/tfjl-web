import 'package:flutter_test/flutter_test.dart';
import 'package:tfjl_assistant/private_sync.dart';

void main() {
  test('WebCrypto gzip 加密向量可被 Flutter 解密', () {
    final env = {
      'v': 1, 'alg': 'hmac-stream-v1', 'zip': 1,
      'salt': 'MDEyMzQ1Njc4OWFiY2RlZg', 'ct': '5DkJk7nmWgUj7rW7PLA-YnYLmo0jSiFO8Z4qWgFBsZJAL3y00WEeYyuaH5i2vm4y4TxgzIQ_wOpoAD8LRdcx3VgknY5_D5yXLLih1p7jow', 'tag': 'QcnPg8IRRlgNehAm-xeHdQ',
    };
    final d = PrivateSync.decrypt(env, 'TestPass123');
    expect(d['v'], 1);
    expect((d['data'] as Map)['note'].toString().contains('塔防gzip测试'), true);
  });
}
