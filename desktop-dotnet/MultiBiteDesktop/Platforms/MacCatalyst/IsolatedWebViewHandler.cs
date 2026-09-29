using System.Runtime.InteropServices;
using CoreGraphics;
using Foundation;
using Microsoft.Maui.Handlers;
using Microsoft.Maui.Platform;
using MultiBiteDesktop.Controls;
using ObjCRuntime;
using WebKit;

namespace MultiBiteDesktop.Platforms.MacCatalyst;

// Gives each IsolatedWebView its own persistent, on-disk WKWebsiteDataStore
// (cookies + localStorage + IndexedDB — where WhatsApp Web keeps its session),
// keyed by the account's DataStoreId, so accounts never share or clobber
// each other's login. WKWebsiteDataStore.dataStoreForIdentifier: isn't bound
// in .NET for macOS/MacCatalyst yet, so it's invoked via the raw Objective-C
// runtime (the standard escape hatch for not-yet-bound Apple APIs).
public class IsolatedWebViewHandler : WebViewHandler
{
    protected override MauiWKWebView CreatePlatformView()
    {
        var config = new WKWebViewConfiguration();

        if (VirtualView is IsolatedWebView { DataStoreId.Length: > 0 } isolated)
        {
            config.WebsiteDataStore = GetOrCreateDataStore(new NSUuid(isolated.DataStoreId));
        }

        var webView = new MauiWKWebView(CGRect.Empty, this, config);

        // Mac Catalyst's WKWebView reports an old WebKit build in its default UA,
        // which trips WhatsApp Web's "unsupported browser" screen. Present as a
        // current desktop Safari so it loads normally.
        webView.CustomUserAgent =
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

        return webView;
    }

    [DllImport("/usr/lib/libobjc.dylib", EntryPoint = "objc_msgSend")]
    private static extern IntPtr objc_msgSend_IntPtr(IntPtr receiver, IntPtr selector, IntPtr arg1);

    private static WKWebsiteDataStore GetOrCreateDataStore(NSUuid identifier)
    {
        var cls = (IntPtr)Class.GetHandle("WKWebsiteDataStore");
        var sel = (IntPtr)Selector.GetHandle("dataStoreForIdentifier:");
        var result = objc_msgSend_IntPtr(cls, sel, (IntPtr)identifier.Handle);
        return Runtime.GetNSObject<WKWebsiteDataStore>(result)!;
    }
}
