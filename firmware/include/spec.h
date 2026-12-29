// GERADO por tools/gen-spec-header.js a partir de shared/esp/spec.js. Não edite à mão: rode `npm run spec:gen`.
#pragma once
#include <stdint.h>

#define SPEC_W 320
#define SPEC_H 240
#define SPEC_STATUS_H 18
#define SPEC_PAD 6
#define SPEC_GAP 5
#define SPEC_DOTS_H 6
#define SPEC_FW_VERSION 18
#define SPEC_BAUD 921600
#define SPEC_COVER 84
#define SPEC_IMG_SLOTS 8
#define SPEC_PACK_MAX 1048576
#define SPEC_INTRO_MAX 737280
#define SPEC_PAGE_MAX 12
#define SPEC_MENU_ID "__menu"
#define SPEC_SLEEP_ID "@sleep"
#define SPEC_LONG_MS 550
#define SPEC_DOUBLE_MS 300
#define SPEC_SWIPE_PX 40
#define SPEC_BOUNCE_PX 12
#define SPEC_BOUNCE_MAX 10
#define SPEC_BOUNCE_COLORS { 0xFF453A, 0xFFD60A, 0x30D158, 0x22D3EE, 0x0A84FF, 0xBF5AF2, 0xFF375F, 0xFF9F0A }
#define SPEC_MAX_FRAME 65536
#define SPEC_FONTS 8

// tipos de quadro do protocolo
#define FR_SYNC 0xA5
#define FR_BAUD 0x3E
#define FR_HELLO 0x01
#define FR_PRESS 0x02
#define FR_CMD 0x03
#define FR_GESTURE 0x04
#define FR_PING 0x05
#define FR_ACK 0x06
#define FR_LOG 0x07
#define FR_PAGEVIEW 0x08
#define FR_CFG_BEGIN 0x10
#define FR_PAGE 0x11
#define FR_CFG_END 0x12
#define FR_VALS 0x13
#define FR_PACK_BEGIN 0x14
#define FR_PACK_DATA 0x15
#define FR_PACK_END 0x16
#define FR_COVER 0x17
#define FR_GOTO 0x18
#define FR_TOAST 0x19
#define FR_TIME 0x1A
#define FR_WIFI 0x1B
#define FR_PONG 0x1C
#define FR_REBOOT 0x1D
#define FR_CALIBRATE 0x1E
#define FR_AUTH 0x1F
#define FR_INTRO_BEGIN 0x20
#define FR_INTRO_DATA 0x21
#define FR_INTRO_END 0x22
#define FR_INTRO_PLAY 0x23

