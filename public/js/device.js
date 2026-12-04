// Device detection shared by pages that switch between the Android and desktop flows
(function () {
    'use strict';

    function detect(ua, uaData, touchPoints, coarsePointer) {
        if (/android/i.test(ua) || (uaData && uaData.platform === 'Android')) return 'android';
        if (/iphone|ipad|ipod/i.test(ua)) return 'ios';

        // iPadOS asks for desktop sites by default and then reports itself as a Mac
        if (/macintosh/i.test(ua) && touchPoints > 1) return 'ios';

        // Android browsers in "Desktop site" mode report a desktop Linux UA, and Firefox and
        // Samsung Internet expose no userAgentData to see through it. A touch-first Linux device
        // is almost always one of those; touch laptops keep a mouse as the primary pointer
        if (/linux/i.test(ua) && !/cros/i.test(ua) && touchPoints > 0 && coarsePointer) {
            return 'android-desktop-mode';
        }

        return 'desktop';
    }

    var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var platform = detect(
        navigator.userAgent || '',
        navigator.userAgentData,
        navigator.maxTouchPoints || 0,
        coarse
    );

    window.MorpheDevice = {
        platform: platform,
        isAndroid: platform === 'android' || platform === 'android-desktop-mode',
        isMobile: platform !== 'desktop'
    };
})();
