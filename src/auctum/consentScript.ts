/**
 * Consent script read aloud to the farmer before a Plot Walk.
 * Version must match CONSENT_SCRIPT_VERSION in plotWalk.ts; the sealed
 * CONSENT record names the version that was read.
 *
 * The Vietnamese text is a working draft: have it reviewed by a native
 * speaker and by counsel (Decree 13/2023 consent requirements) before the pilot.
 */
export const CONSENT_SCRIPT = {
  en: [
    "AUCTUM records the boundary of your coffee plot. This shows buyers in Europe that the coffee was not grown on forest land cleared after 2020.",
    "The map and your details stay in Vietnam, with you and your collector. Buyers see a proof that the plot passed the checks, not your name, phone or map.",
    "You can ask to see your plot record, correct it, or withdraw it at any time through your collector.",
    "Do you agree to us walking and recording the boundary of your plot today?",
  ],
  vi: [
    "AUCTUM ghi lại ranh giới vườn cà phê của anh/chị. Việc này giúp chứng minh với người mua ở châu Âu rằng cà phê không được trồng trên đất rừng bị phá sau năm 2020.",
    "Bản đồ và thông tin của anh/chị được lưu giữ tại Việt Nam, chỉ anh/chị và người thu mua được xem. Người mua chỉ thấy bằng chứng vườn đã đạt kiểm tra, không thấy tên, số điện thoại hay bản đồ của anh/chị.",
    "Anh/chị có thể yêu cầu xem, sửa hoặc rút lại hồ sơ vườn bất cứ lúc nào thông qua người thu mua.",
    "Anh/chị có đồng ý để chúng tôi đi và ghi lại ranh giới vườn hôm nay không?",
  ],
} as const;
