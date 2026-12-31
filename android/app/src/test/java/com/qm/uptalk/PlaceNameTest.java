package com.qm.uptalk;

import static org.junit.Assert.assertEquals;

import java.util.Arrays;
import org.junit.Test;

public class PlaceNameTest {
    private static void is(String want, String... lines) { assertEquals(want, PlaceName.of(Arrays.asList(lines))); }

    @Test public void names() {
        is("인천 서해구 가좌동", "대한민국 인천광역시 서구 가좌동 1-2");
        is("인천 서해구 가좌1동", "대한민국 인천광역시 서구 가좌1동");
        is("인천 서해구 가좌동", "대한민국 인천광역시 서해구 가좌동 1-2");
        is("인천 검단구 마전동", "대한민국 인천광역시 서구 마전동 3");
        is("인천 검단구 당하동", "대한민국 인천광역시 검단구 당하동 3");
        is("대구 서구 비산동", "대한민국 대구광역시 서구 비산동 3");
        is("서울 중구 을지로3가", "대한민국 서울특별시 중구 을지로3가 5");
        is("성남시 분당구 정자동", "대한민국 경기도 성남시 분당구 정자동 7");
        is("경기 김포시 고촌읍", "대한민국 경기도 김포시 고촌읍 신곡리 9");
        is("세종 조치원읍", "대한민국 세종특별자치시 조치원읍 2");
    }

    @Test public void roadAddressUsesNextLine() {
        is("인천 서해구 가좌동", "대한민국 인천광역시 서구 가좌로 9 101동", "인천광역시 서구 가좌동");
        is("인천 서구", "대한민국 인천광역시 서구 가좌로 9 101동");
        is("인천 서해구 심곡동", "대한민국 인천광역시 연희동 4 아파트", "대한민국 인천광역시 서구 심곡로", "대한민국 인천광역시 서구 심곡동");
        is("", "Unnamed Road", null);
        is("");
    }

    @Test public void shortName() {
        assertEquals("가좌동", PlaceName.shortOf("인천 서해구 가좌동"));
        assertEquals("", PlaceName.shortOf(""));
    }
}
