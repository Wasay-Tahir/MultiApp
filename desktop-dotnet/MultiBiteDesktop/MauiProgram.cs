using Microsoft.Extensions.Logging;
using MultiBiteDesktop.Controls;
#if MACCATALYST
using MultiBiteDesktop.Platforms.MacCatalyst;
#elif WINDOWS
using MultiBiteDesktop.Platforms.Windows;
#endif

namespace MultiBiteDesktop;

public static class MauiProgram
{
	public static MauiApp CreateMauiApp()
	{
		var builder = MauiApp.CreateBuilder();
		builder
			.UseMauiApp<App>()
			.ConfigureFonts(fonts =>
			{
				fonts.AddFont("OpenSans-Regular.ttf", "OpenSansRegular");
				fonts.AddFont("OpenSans-Semibold.ttf", "OpenSansSemibold");
			})
			.ConfigureMauiHandlers(handlers =>
			{
#if MACCATALYST || WINDOWS
				handlers.AddHandler<IsolatedWebView, IsolatedWebViewHandler>();
#endif
			});

#if DEBUG
		builder.Logging.AddDebug();
#endif

		return builder.Build();
	}
}
