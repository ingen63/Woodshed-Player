// #54/AK1 (#177, M10): the sign-in window of the system for the cloud sign-in, as MainFlutterWindow.swift of the Flutter
// app: ASWebAuthenticationSession; the provider answers through a custom URL scheme (Safari with «HTTPS-Only» refuses a
// redirect to http://127.0.0.1). Called by src/web_auth.rs on the main thread.
#import <AppKit/AppKit.h>
#import <AuthenticationServices/AuthenticationServices.h>

/// The answer of one sign-in, exactly once per started session: the redirect URL; or both NULL (the user closed the
/// window); or an error text.
typedef void (*wp_web_auth_done)(void *context, const char *url, const char *error);

@interface WPWebAuthAnchor : NSObject <ASWebAuthenticationPresentationContextProviding>
@end

@implementation WPWebAuthAnchor
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session {
  (void)session;
  NSWindow *window = NSApp.keyWindow ?: NSApp.mainWindow;
  return window ?: NSApp.windows.firstObject;
}
@end

static ASWebAuthenticationSession *current;
static WPWebAuthAnchor *anchor;

/// Opens `url` in the sign-in window and waits for the redirect to `scheme`. 0 if the window opened (`done` follows),
/// -1 for a wrong URL or scheme, -2 if the window did not open (`done` does not follow). A session still open is
/// cancelled first (its `done` gets both NULL).
int wp_web_auth_start(const char *url, const char *scheme, wp_web_auth_done done, void *context) {
  [current cancel];
  current = nil;
  NSURL *target = url ? [NSURL URLWithString:@(url)] : nil;
  NSString *callbackScheme = scheme ? @(scheme) : @"";
  if (target == nil || callbackScheme.length == 0)
    return -1;
  ASWebAuthenticationSessionCompletionHandler handler = ^(NSURL *callback, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (callback != nil) {
        done(context, callback.absoluteString.UTF8String, NULL);
      } else if ([error.domain isEqualToString:ASWebAuthenticationSessionErrorDomain] &&
                 error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin) {
        done(context, NULL, NULL);
      } else {
        done(context, NULL, (error.localizedDescription ?: @"no answer").UTF8String);
      }
    });
  };
  ASWebAuthenticationSession *session;
  if (@available(macOS 14.4, *)) {
    ASWebAuthenticationSessionCallback *callback =
        [ASWebAuthenticationSessionCallback callbackWithCustomScheme:callbackScheme];
    session = [[ASWebAuthenticationSession alloc] initWithURL:target callback:callback completionHandler:handler];
  } else {
    session = [[ASWebAuthenticationSession alloc] initWithURL:target
                                            callbackURLScheme:callbackScheme
                                            completionHandler:handler];
  }
  if (anchor == nil)
    anchor = [WPWebAuthAnchor new];
  session.presentationContextProvider = anchor;
  current = session;
  if (![session start]) {
    current = nil;
    return -2;
  }
  return 0;
}

/// Closes a sign-in window that is still open; its `done` gets both NULL.
void wp_web_auth_cancel(void) {
  [current cancel];
  current = nil;
}
